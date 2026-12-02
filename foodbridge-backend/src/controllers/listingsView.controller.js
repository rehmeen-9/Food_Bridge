const pool = require('../config/db');

exports.getMyListings = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT *
       FROM food_listings
       WHERE vendor_id = $1
         AND status <> 'removed'
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    res.json({ listings: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/listings/:id   (any logged-in user)
// Returns what listing-details.html needs, including whether this user can claim it.
exports.getListing = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ message: 'Listing not found' });

    const result = await pool.query(
      `SELECT l.*, u.name AS vendor_name, u.phone AS vendor_phone, u.about AS vendor_about,
              (SELECT ROUND(AVG(r.score)::numeric, 1) FROM ratings r WHERE r.vendor_id = l.vendor_id) AS trust_score,
              (SELECT COUNT(*) FROM ratings r WHERE r.vendor_id = l.vendor_id) AS rating_count
       FROM food_listings l
       JOIN users u ON u.id = l.vendor_id
       WHERE l.id = $1
         AND l.status <> 'removed'`,
      [id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Listing not found' });

    const l = result.rows[0];
    const isOwner = l.vendor_id === req.user.id;
    const isRecipient = req.user.role === 'recipient';

    // This recipient's latest claim on this listing (if any)
    let myClaim = null;
    if (isRecipient) {
      const c = await pool.query(
        `SELECT id, status, quantity FROM claims
         WHERE listing_id = $1 AND recipient_id = $2 AND status <> 'rejected'
         ORDER BY id DESC LIMIT 1`,
        [id, req.user.id]
      );
      myClaim = c.rows[0] || null;
    }

    const hasActiveClaim = !!myClaim && (myClaim.status === 'pending' || myClaim.status === 'approved');
    const canClaim =
      isRecipient &&
      l.status === 'available' &&
      l.quantity > 0 &&
      new Date(l.expiry_time) > new Date() &&
      !hasActiveClaim;

    // Privacy: address and phone only for the owner, or after the vendor approves this recipient's claim
    const contactVisible = isOwner || (!!myClaim && (myClaim.status === 'approved' || myClaim.status === 'completed'));

    const listing = {
      id: l.id,
      title: l.title,
      description: l.description,
      food_type: l.food_type,
      quantity: l.quantity,
      status: l.status,
      photo_url: l.photo_url,
      pickup_start: l.pickup_start,
      pickup_end: l.expiry_time,
      expiry_time: l.expiry_time,
      vendor_id: l.vendor_id,
      vendor_name: l.vendor_name,
      vendor: {
        name: l.vendor_name,
        about: l.vendor_about,
        trust_score: l.trust_score === null ? null : Number(l.trust_score),
        rating_count: Number(l.rating_count),
      },
      can_claim: canClaim,
      contact_visible: contactVisible,
      pickup_address: contactVisible ? l.pickup_address : null,
      vendor_phone: contactVisible ? l.vendor_phone : null,
      my_claim: myClaim,
    };
    // Exact map coordinates only for the owner
    if (isOwner) {
      listing.latitude = l.latitude;
      listing.longitude = l.longitude;
    }

    res.json({ listing });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/listings/:id/claims   (vendor who owns the listing)
// Who has claimed this listing, and how much.
exports.getListingClaims = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ message: 'Listing not found' });

    const found = await pool.query('SELECT vendor_id FROM food_listings WHERE id = $1', [id]);
    if (found.rows.length === 0) return res.status(404).json({ message: 'Listing not found' });
    if (found.rows[0].vendor_id !== req.user.id) {
      return res.status(403).json({ message: 'You can only view claims for your own listings' });
    }

        const result = await pool.query(
      `SELECT c.id, c.quantity, c.status, c.created_at,
              u.id AS recipient_id, u.name AS recipient_name,
              (SELECT ROUND(AVG(x.score)::numeric, 1) FROM ratings x WHERE x.ratee_id = u.id) AS trust_score,
              (SELECT COUNT(*) FROM ratings x WHERE x.ratee_id = u.id) AS rating_count,
              (SELECT score FROM ratings x WHERE x.claim_id = c.id AND x.rater_id = $2) AS my_review
       FROM claims c
       JOIN users u ON u.id = c.recipient_id
       WHERE c.listing_id = $1
       ORDER BY c.created_at DESC`,
      [id, req.user.id]
    );
    res.json({ claims: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};
