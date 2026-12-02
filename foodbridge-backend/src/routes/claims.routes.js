const router = require('express').Router();
const { authenticate, authorizeRoles } = require('../middleware/auth');
const {
  createClaim, getMyClaims, approveClaim, rejectClaim,completeClaim, cancelClaim, leaveReview,
} = require('../controllers/claims.controller');

router.post('/', authenticate, authorizeRoles('recipient'), createClaim);
router.get('/mine', authenticate, authorizeRoles('recipient'), getMyClaims);
router.patch('/:id/cancel', authenticate, authorizeRoles('recipient'), cancelClaim);

router.patch('/:id/approve', authenticate, authorizeRoles('vendor'), approveClaim);
router.patch('/:id/reject', authenticate, authorizeRoles('vendor'), rejectClaim);
router.patch('/:id/complete', authenticate, authorizeRoles('vendor'), completeClaim);

router.post('/:id/review', authenticate, authorizeRoles('vendor', 'recipient'), leaveReview);

module.exports = router;
