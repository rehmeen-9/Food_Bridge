const pool = require('../config/db');

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;
const PHONE_REGEX = /^\+?[0-9\s\-()]{7,20}$/;
const PROFILE_COLUMNS = 'id, name, username, email, role, phone, address, created_at';

// ---------- View my profile ----------
exports.getMe = async (req, res) => {
  try {
    const result = await pool.query(`SELECT ${PROFILE_COLUMNS} FROM users WHERE id = $1`, [req.user.id]);
    if (!result.rows[0]) return res.status(404).json({ message: 'Account not found' });
    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Edit my profile (name, username, phone, address only) ----------
exports.updateMe = async (req, res) => {
  try {
    const body = req.body || {};
    const editable = ['name', 'username', 'phone', 'address'];
    // email, role, password and id in the request body are ignored on purpose
    if (!editable.some((k) => body[k] !== undefined)) {
      return res.status(400).json({ message: 'Nothing to update. You can change name, username, phone and address.' });
    }

    const current = (await pool.query(`SELECT ${PROFILE_COLUMNS} FROM users WHERE id = $1`, [req.user.id])).rows[0];
    if (!current) return res.status(404).json({ message: 'Account not found' });

    let { name, username, phone, address } = current;

    if (body.name !== undefined) {
      name = String(body.name).trim();
      if (!name || name.length > 100) {
        return res.status(400).json({ message: 'Name is required and must be at most 100 characters' });
      }
    }

    if (body.username !== undefined) {
      username = String(body.username).trim();
      if (!USERNAME_REGEX.test(username)) {
        return res.status(400).json({
          message: 'Username must be 3 to 30 characters and contain only letters, numbers and underscores',
        });
      }
      if (username.toLowerCase() !== current.username.toLowerCase()) {
        const taken = await pool.query('SELECT 1 FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2', [username, req.user.id]);
        if (taken.rows.length > 0) return res.status(409).json({ message: 'Username is already taken' });
      }
    }

    if (body.phone !== undefined) {
      const p = String(body.phone).trim();
      if (p === '') {
        phone = null;
      } else if (!PHONE_REGEX.test(p)) {
        return res.status(400).json({ message: 'Phone number is not valid. Use digits, spaces, + - and brackets (7 to 20 characters).' });
      } else {
        phone = p;
      }
    }

    if (body.address !== undefined) {
      const a = String(body.address).trim();
      if (a.length > 300) return res.status(400).json({ message: 'Address must be at most 300 characters' });
      address = a === '' ? null : a;
    }

    const updated = await pool.query(
      `UPDATE users SET name = $1, username = $2, phone = $3, address = $4
       WHERE id = $5 RETURNING ${PROFILE_COLUMNS}`,
      [name, username, phone, address, req.user.id]
    );
    res.json({ message: 'Profile updated successfully', user: updated.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ message: 'Username is already taken' });
    }
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};
