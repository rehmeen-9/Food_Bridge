


const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { getMe, updateMe } = require('../controllers/users.controller');

router.get('/me', authenticate, getMe);
router.put('/me', authenticate, updateMe);

module.exports = router;
