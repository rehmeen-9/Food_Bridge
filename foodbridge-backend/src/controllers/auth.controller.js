const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/; // 8+ chars, upper, lower, number
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/; // letters, numbers, underscore; 3 to 30 characters

exports.register = async (req, res) => {
  try {
    const { name, username, email, password, role, phone, address } = req.body;

    if (!name || !username || !email || !password || !role) {
      return res.status(400).json({ message: 'name, username, email, password and role are required' });
    }
    const cleanUsername = String(username).trim();
    if (!USERNAME_REGEX.test(cleanUsername)) {
      return res.status(400).json({
        message: 'Username must be 3 to 30 characters and contain only letters, numbers and underscores',
      });
    }
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: 'Invalid email format' });
    }
    if (!PASSWORD_REGEX.test(password)) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters and include an uppercase letter, a lowercase letter and a number',
      });
    }
    // Admins can't self-register
    if (!['vendor', 'recipient'].includes(role)) {
      return res.status(400).json({ message: 'Role must be vendor or recipient' });
    }

    const lowerEmail = email.toLowerCase();
    const existing = await pool.query(
      'SELECT email, username FROM users WHERE email = $1 OR LOWER(username) = LOWER($2)',
      [lowerEmail, cleanUsername]
    );
    if (existing.rows.some((r) => r.email === lowerEmail)) {
      return res.status(409).json({ message: 'Email is already registered' });
    }
    if (existing.rows.length > 0) {
      return res.status(409).json({ message: 'Username is already taken' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (name, username, email, password_hash, role, phone, address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, username, email, role, phone, address, created_at`,
      [name, cleanUsername, lowerEmail, passwordHash, role, phone || null, address || null]
    );
    const user = result.rows[0];
    const token = jwt.sign({ id: user.id, role: user.role, tv: 0 }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '1d',
    });
    res.status(201).json({ message: 'Registration successful', token, user });
  } catch (err) {
    if (err.code === '23505') {
      // Two people registered the same email or username at the same moment
      return res.status(409).json({ message: 'Email or username is already registered' });
    }
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.login = async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required' });
    }

    const result = await pool.query('SELECT * FROM users WHERE LOWER(username) = LOWER($1)', [String(username).trim()]);
    const user = result.rows[0];

    // Same message for both cases so attackers can't tell which usernames exist
    if (!user || !(await bcrypt.compare(String(password), user.password_hash))) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    const token = jwt.sign({ id: user.id, role: user.role, tv: user.token_version }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '1d',
    });

    res.json({
      message: 'Login successful',
      token,
      user: { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.logout = (req, res) => {
  // The frontend deletes the token. This endpoint just confirms it.
  res.json({ message: 'Logged out successfully' });
};
