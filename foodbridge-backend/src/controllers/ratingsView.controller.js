const pool = require('../config/db');

// GET /api/ratings/user/:id   (any logged-in user)
// Shows the ratings another user has received: stars, comment, date, rater's name. Newest first.
// Contact details (email, phone, address) are never included.
exports.getUserRatings = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid user id' });

    const u = await pool.query('SELECT id, name, role FROM users WHERE id = $1', [id]);
    if (u.rows.length === 0) return res.status(404).json({ message: 'User not found' });

    const r = await pool.query(
      `SELECT r.id, r.score, r.comment, r.created_at,
              COALESCE(rater.name, 'A FoodBridge user') AS rater_name
       FROM ratings r
       LEFT JOIN users rater ON rater.id = r.rater_id
       WHERE r.ratee_id = $1
       ORDER BY r.created_at DESC, r.id DESC`,
      [id]
    );

    const ratings = r.rows;
    const count = ratings.length;
    const average = count ? Math.round((ratings.reduce((sum, x) => sum + x.score, 0) / count) * 10) / 10 : null;

    res.json({ user: u.rows[0], trust_score: average, rating_count: count, ratings });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};