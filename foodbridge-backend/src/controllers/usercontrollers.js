const pool = require('../config/db');

// GET /api/users/:id/profile   (any logged-in user)
// The user's name and every rating they received, newest first.
// Only the rater's name is returned, never their email or phone.
exports.getProfile = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ message: 'User not found' });

    const u = await pool.query("SELECT id, name, role FROM users WHERE id = $1 AND role IN ('vendor', 'recipient')", [id]);
    if (!u.rows[0]) return res.status(404).json({ message: 'User not found' });

    const ratings = await pool.query(
      `SELECT r.score, r.comment, r.created_at, p.name AS reviewer_name
       FROM ratings r JOIN users p ON p.id = r.rater_id
       WHERE r.ratee_id = $1
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 100`,
      [id]
    );

    res.json({ user: u.rows[0], reviews: ratings.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};
