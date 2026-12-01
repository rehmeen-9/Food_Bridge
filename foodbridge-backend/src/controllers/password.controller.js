const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { sendMail } = require('../config/mailer');

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const PASSWORD_MESSAGE =
  'Password must be at least 8 characters and include an uppercase letter, a lowercase letter and a number';
const RESET_MINUTES = Number(process.env.RESET_TOKEN_MINUTES) || 30;
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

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

    const result = await pool.query('SELECT id, role, password_hash FROM users WHERE id = $1', [req.user.id]);
    const user = result.rows[0];
    if (!user) return res.status(401).json({ message: 'Account not found' });

    if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }
    if (await bcrypt.compare(newPassword, user.password_hash)) {
      return res.status(400).json({ message: 'New password must be different from the current password' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    // Increasing token_version invalidates every token issued before this moment
    const updated = await pool.query(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2 RETURNING token_version',
      [newHash, user.id]
    );
    await pool.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [user.id]);

    // New token for this device so the user stays logged in here
    const token = jwt.sign(
      { id: user.id, role: user.role, tv: updated.rows[0].token_version },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );
    res.json({ message: 'Password changed successfully. Other devices have been signed out.', token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Forgot password (logged out) ----------
exports.forgotPassword = async (req, res) => {
  const genericResponse = { message: 'If an account exists for that email, a reset link has been sent.' };
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ message: 'Email is required' });

    const result = await pool.query('SELECT id, name, email FROM users WHERE email = $1', [email]);
    const user = result.rows[0];

    if (user) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      // Only one active reset link per user
      await pool.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [user.id]);
      await pool.query(
        `INSERT INTO password_resets (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '${RESET_MINUTES} minutes')`,
        [user.id, hashToken(rawToken)]
      );

      const baseUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
      const link = `${baseUrl}/reset-password.html?token=${rawToken}`;
      // Not awaited, so the response time does not reveal whether the account exists
      sendMail({
        to: user.email,
        subject: 'Reset your FoodBridge password',
        text: `Hi ${user.name},\n\nUse this link to reset your password. It expires in ${RESET_MINUTES} minutes and can be used once:\n\n${link}\n\nIf you did not request this, ignore this email.`,
      }).catch((e) => console.error('Email failed:', e.message));
    }

    res.json(genericResponse); // identical for registered and unregistered emails
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Reset password (from the emailed link) ----------
exports.resetPassword = async (req, res) => {
  const client = await pool.connect();
  try {
    const { token, newPassword, confirmPassword } = req.body;

    if (!token || !newPassword || !confirmPassword) {
      return res.status(400).json({ message: 'Token, new password and confirmation are required' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ message: 'New password and confirmation do not match' });
    }
    if (!PASSWORD_REGEX.test(newPassword)) {
      return res.status(400).json({ message: PASSWORD_MESSAGE });
    }

    await client.query('BEGIN');
    const found = await client.query(
      `SELECT id, user_id FROM password_resets
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [hashToken(token)]
    );
    const reset = found.rows[0];
    if (!reset) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        message: 'This reset link is invalid or has expired. Please request a new one.',
        code: 'RESET_LINK_INVALID',
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await client.query(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2',
      [newHash, reset.user_id]
    );
    await client.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [reset.user_id]);
    await client.query('COMMIT');

    res.json({ message: 'Password reset successful. Please log in with your new password.' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};
