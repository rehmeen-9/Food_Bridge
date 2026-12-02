const pool = require('../config/db');

// Marks every available listing whose pickup window has ended as expired.
// Claimed and completed listings are left alone on purpose.
async function expireOverdueListings() {
  const result = await pool.query(
    "UPDATE food_listings SET status = 'expired' WHERE status = 'available' AND expiry_time <= NOW()"
  );
  return result.rowCount;
}

// Runs before listings requests. A failure here must never block the real request.
async function expireMiddleware(req, res, next) {
  // Image requests are frequent and don't need the check
  if (req.method === 'GET' && req.path.endsWith('/image')) return next();
  try {
    await expireOverdueListings();
  } catch (err) {
    console.error('Expiry check failed:', err.message);
  }
  next();
}

module.exports = { expireOverdueListings, expireMiddleware };
