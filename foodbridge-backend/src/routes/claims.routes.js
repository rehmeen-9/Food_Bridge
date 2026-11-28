const router = require('express').Router();
const { authenticate, authorizeRoles } = require('../middleware/auth');
const { createClaim, getMyClaims } = require('../controllers/claims.controller');

router.post('/', authenticate, authorizeRoles('recipient'), createClaim);
router.get('/mine', authenticate, authorizeRoles('recipient'), getMyClaims);

module.exports = router;