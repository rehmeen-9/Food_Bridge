const router = require('express').Router();
const { authenticate, authorizeRoles } = require('../middleware/auth');
const {
  createClaim, getMyClaims, approveClaim, rejectClaim, completeClaim, leaveReview,
} = require('../controllers/claims.controller');

router.post('/', authenticate, authorizeRoles('recipient'), createClaim);
router.get('/mine', authenticate, authorizeRoles('recipient'), getMyClaims);

// Vendor decisions on claims for their own listings
router.patch('/:id/approve', authenticate, authorizeRoles('vendor'), approveClaim);
router.patch('/:id/reject', authenticate, authorizeRoles('vendor'), rejectClaim);
router.patch('/:id/complete', authenticate, authorizeRoles('vendor'), completeClaim);

// Either side of a completed claim can review the other
router.post('/:id/review', authenticate, authorizeRoles('vendor', 'recipient'), leaveReview);

module.exports = router;
