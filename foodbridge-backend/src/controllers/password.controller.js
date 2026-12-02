const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { sendMail } = require('../config/mailer');

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const PASSWORD_MESSAGE =
  'Password must be at least 8 characters and include an uppercase letter, a lowercase letter and a number';
const RESET_MINUTES = Number(process.env.RESET_TOKEN_MINUTES) || 15;
const MAX_ATTEMPTS = 5;
const INVALID_MESSAGE = 'The code is invalid or has expired. Please request a new one.';

// Keyed hash, because a plain hash of a 6-digit number is easy to brute-force
const hashCode = (userId, code) =>
  crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${userId}:${code}`).digest('hex');
const safeEqual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function notifyPasswordChanged(user) {
  // Not awaited: a failing email must never block the password change
  sendMail({
    to: user.email,
    subject: 'Your FoodBridge password was changed',
    text: `Hi ${user.name},\n\nYour FoodBridge password was just changed. If this was you, no action is needed.\n\nIf it was not you, reset your password immediately using "Forgot password" on the login page.`,
  }).catch((e) => console.error('Email failed:', e.message));
}

// ---------- Change password (logged in) ----------
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ message: 'Current password, new password and confirmation are required' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ message: 'New password and confirmation do not match' });
    }
    if (!PASSWORD_REGEX.test(newPassword)) {
      return res.status(400).json({ message: PASSWORD_MESSAGE });
    }

    const result = await pool.query('SELECT id, name, email, role, password_hash FROM users WHERE id = $1', [req.user.id]);
    const user = result.rows[0];
    if (!user) return res.status(401).json({ message: 'Account not found' });

    if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }
    if (await bcrypt.compare(newPassword, user.password_hash)) {
      return res.status(400).json({ message: 'New password must be different from the current password' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const updated = await pool.query(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2 RETURNING token_version',
      [newHash, user.id]
    );
    await pool.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [user.id]);

    const token = jwt.sign(
      { id: user.id, role: user.role, tv: updated.rows[0].token_version },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );
    notifyPasswordChanged(user);
    res.json({ message: 'Password changed successfully. Other devices have been signed out.', token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Forgot password (logged out): email a 6-digit code ----------
exports.forgotPassword = async (req, res) => {
  const genericResponse = { message: 'If an account exists for that email, a reset code has been sent.' };
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ message: 'Email is required' });

    const result = await pool.query('SELECT id, name, email FROM users WHERE email = $1', [email]);
    const user = result.rows[0];

    if (user) {
      const code = String(crypto.randomInt(100000, 1000000)); // 6 digits
      // Only one active code per user
      await pool.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [user.id]);
      await pool.query(
        `INSERT INTO password_resets (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '${RESET_MINUTES} minutes')`,
        [user.id, hashCode(user.id, code)]
      );

      // Not awaited, so the response time does not reveal whether the account exists
      sendMail({
        to: user.email,
        subject: 'Your FoodBridge password reset code',
        text: `Hi ${user.name},\n\nYour password reset code is:\n\n    ${code}\n\nIt expires in ${RESET_MINUTES} minutes and can be used once. Never share this code with anyone.\n\nIf you did not request this, ignore this email.`,
      }).catch((e) => console.error('Email failed:', e.message));
    }

    res.json(genericResponse); // identical for registered and unregistered emails
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Reset password: email + code + new password ----------
exports.resetPassword = async (req, res) => {
  const client = await pool.connect();
  const invalid = () => res.status(400).json({ message: INVALID_MESSAGE, code: 'RESET_CODE_INVALID' });
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const { newPassword, confirmPassword } = req.body;

    if (!email || !code || !newPassword || !confirmPassword) {
      return res.status(400).json({ message: 'Email, code, new password and confirmation are required' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ message: 'New password and confirmation do not match' });
    }
    if (!PASSWORD_REGEX.test(newPassword)) {
      return res.status(400).json({ message: PASSWORD_MESSAGE });
    }

    await client.query('BEGIN');
    const found = await client.query(
      `SELECT r.id, r.user_id, r.token_hash, r.attempts, u.name, u.email
       FROM password_resets r JOIN users u ON u.id = r.user_id
       WHERE u.email = $1 AND r.used_at IS NULL AND r.expires_at > NOW()
       ORDER BY r.id DESC LIMIT 1
       FOR UPDATE OF r`,
      [email]
    );
    const reset = found.rows[0];

    // Unknown email, no active code, expired or too many attempts: same answer for all
    if (!reset || reset.attempts >= MAX_ATTEMPTS) {
      await client.query('ROLLBACK');
      return invalid();
    }

    const codeOk = /^\d{6}$/.test(code) && safeEqual(hashCode(reset.user_id, code), reset.token_hash);
    if (!codeOk) {
      await client.query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1', [reset.id]);
      await client.query('COMMIT'); // keep the attempt count
      return invalid();
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await client.query(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2',
      [newHash, reset.user_id]
    );
    await client.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [reset.user_id]);
    await client.query('COMMIT');

    notifyPasswordChanged(reset);
    res.json({ message: 'Password reset successful. Please log in with your new password.' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};
