
const pool = require('../config/db');

// GET /api/notifications
// Returns notifications belonging to the logged-in user
exports.getNotifications = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, title, message, claim_id, listing_id,
              is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.user.id]
    );

    res.json({
      notifications: result.rows,
      unread_count: result.rows.filter(n => !n.is_read).length
    });

  } catch (err) {
    console.error('Get notifications error:', err);

    res.status(500).json({
      message: 'Server error'
    });
  }
};


// PATCH /api/notifications/:id/read
// Marks one notification as read
exports.markAsRead = async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({
        message: 'Invalid notification ID'
      });
    }

    const result = await pool.query(
      `UPDATE notifications
       SET is_read = TRUE
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [id, req.user.id]
    );

    if (!result.rows.length) {
      return res.status(404).json({
        message: 'Notification not found'
      });
    }

    res.json({
      message: 'Notification marked as read'
    });

  } catch (err) {
    console.error('Mark notification as read error:', err);

    res.status(500).json({
      message: 'Server error'
    });
  }
};
