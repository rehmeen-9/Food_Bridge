const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { getUserRatings } = require('../controllers/ratingsView.controller');

router.get('/user/:id', authenticate, getUserRatings);

module.exports = router;