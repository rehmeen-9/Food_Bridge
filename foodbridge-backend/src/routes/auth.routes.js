const router = require('express').Router();
const { register, login, logout } = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');
const { changePassword, forgotPassword, resetPassword } = require('../controllers/password.controller');

router.post('/register', register);
router.post('/login', login);
router.post('/logout', authenticate, logout);
router.post('/change-password', authenticate, changePassword);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);

module.exports = router;
