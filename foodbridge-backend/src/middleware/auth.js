const jwt = require('jsonwebtoken');
const pool = require('../config/db');

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'Authentication required' });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }

  try {
    const result = await pool.query('SELECT role, token_version FROM users WHERE id = $1', [payload.id]);
    const user = result.rows[0];
    // Tokens issued before this change have no "tv" and count as version 0
    if (!user || user.token_version !== (payload.tv || 0)) {
      return res.status(401).json({ message: 'Session is no longer valid. Please log in again.' });
    }
    req.user = { id: payload.id, role: user.role }; // role comes from the database
    next();
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
}

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to do this' });
    }
    next();
  };
}

module.exports = { authenticate, authorizeRoles };


