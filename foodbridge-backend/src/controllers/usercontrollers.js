const pool = require('../config/db');

// GET /api/users/:id/profile   (any logged-in user)
// Name, trust score and the written reviews other people left for this user, with dates.
exports.getProfile = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ message: 'User not found' });

    const u = await pool.query("SELECT id, name, role, about FROM users WHERE id = $1 AND role IN ('vendor', 'recipient')", [id]);
    if (!u.rows[0]) return res.status(404).json({ message: 'User not found' });

    const stats = await pool.query(
      'SELECT ROUND(AVG(score)::numeric, 1) AS trust_score, COUNT(*) AS rating_count FROM ratings WHERE ratee_id = $1',
      [id]
    );
    const reviews = await pool.query(
      `SELECT r.score, r.comment, r.created_at, p.name AS reviewer_name
       FROM ratings r JOIN users p ON p.id = r.rater_id
       WHERE r.ratee_id = $1 AND r.comment IS NOT NULL
       ORDER BY r.created_at DESC LIMIT 50`,
      [id]
    );

    const s = stats.rows[0];
    res.json({
      user: {
        id: u.rows[0].id,
        name: u.rows[0].name,
        role: u.rows[0].role,
        about: u.rows[0].about,
        trust_score: s.trust_score === null ? null : Number(s.trust_score),
        rating_count: Number(s.rating_count),
      },
      reviews: reviews.rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};
