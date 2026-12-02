const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { getProfile } = require('../controllers/users.controller');

router.get('/:id/profile', authenticate, getProfile);

module.exports = router;
