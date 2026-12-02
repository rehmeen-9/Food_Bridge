
const router = require('express').Router();

const { authenticate } = require('../middleware/auth');

const {
  getNotifications,
  markAsRead
} = require('../controllers/notifications.controller');

// Get notifications for logged-in user
router.get('/', authenticate, getNotifications);

// Mark a notification as read
router.patch('/:id/read', authenticate, markAsRead);

module.exports = router;
