const pool = require('../config/db');
const { sendMail } = require('../config/mailer');

// Small helper: throw an error that carries an HTTP status
function fail(http, message) {
  const e = new Error(message);
  e.http = http;
  return e;
}

// POST /api/claims   (recipient only)   body: { listing_id, quantity }
// Checks the listing, records the claim and lowers the listing quantity, all in one transaction.
exports.createClaim = async (req, res) => {
  const listingId = Number(req.body.listing_id);
  const qty = req.body.quantity === undefined || req.body.quantity === '' ? 1 : Number(req.body.quantity);

  if (!Number.isInteger(listingId) || listingId < 1) {
    return res.status(400).json({ message: 'A valid listing_id is required' });
  }
  if (!Number.isInteger(qty) || qty < 1) {
    return res.status(400).json({ message: 'Quantity must be a whole number of at least 1' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FOR UPDATE locks the row so two recipients can't claim the last item at the same moment
    const found = await client.query(
      'SELECT id, quantity, status, expiry_time FROM food_listings WHERE id = $1 FOR UPDATE',
      [listingId]
    );
    const listing = found.rows[0];

    if (!listing || listing.status === 'removed') throw fail(404, 'Listing not found');
    if (listing.status !== 'available') throw fail(409, 'This listing is no longer available');
    if (new Date(listing.expiry_time) <= new Date()) throw fail(409, 'The pickup window for this listing has ended');
    if (listing.quantity < 1) throw fail(409, 'This listing has no food left');
    if (qty > listing.quantity) throw fail(409, 'Only ' + listing.quantity + ' left. Please ask for fewer');

    const existing = await client.query(
      "SELECT id FROM claims WHERE listing_id = $1 AND recipient_id = $2 AND status IN ('pending', 'approved')",
      [listingId, req.user.id]
    );
    if (existing.rows.length) throw fail(409, 'You already have an active claim on this listing');

    const claim = await client.query(
      `INSERT INTO claims (listing_id, recipient_id, quantity, status)
       VALUES ($1, $2, $3, 'pending')
       RETURNING id, listing_id, quantity, status, created_at`,
      [listingId, req.user.id, qty]
    );

    // Update the available quantity. When it reaches 0 the listing is marked claimed.
    const left = listing.quantity - qty;
    await client.query('UPDATE food_listings SET quantity = $1, status = $2 WHERE id = $3', [
      left,
      left === 0 ? 'claimed' : 'available',
      listingId,
    ]);

    await client.query('COMMIT');
    res.status(201).json({ message: 'Claim sent. Waiting for the vendor to approve it', claim: claim.rows[0], quantity_left: left });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.http) return res.status(err.http).json({ message: err.message });
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
};

// GET /api/claims/mine   (recipient only): the recipient's own claims
exports.getMyClaims = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.listing_id, c.quantity, c.status, c.created_at,
              l.title, l.food_type, l.photo_url, l.pickup_start, l.expiry_time AS pickup_end, l.pickup_address,
              u.id AS vendor_id, u.name AS vendor_name, u.phone AS vendor_phone,
              (SELECT score FROM ratings WHERE claim_id = c.id AND rater_id = $1) AS my_review
       FROM claims c
       JOIN food_listings l ON l.id = c.listing_id
       JOIN users u ON u.id = l.vendor_id
       WHERE c.recipient_id = $1
       ORDER BY c.created_at DESC`,
      [req.user.id]
    );

    // Privacy: address and phone only after the vendor approves
    const claims = result.rows.map((c) => {
      const visible = c.status === 'approved' || c.status === 'completed';
      return { ...c, pickup_address: visible ? c.pickup_address : null, vendor_phone: visible ? c.vendor_phone : null };
    });
    res.json({ claims });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---------- Vendor decisions and reviews ----------

// Tells the recipient by email. Never blocks or breaks the request if the email fails.
async function notifyRecipient(userId, subject, text) {
  try {
    const u = await pool.query('SELECT email, name FROM users WHERE id = $1', [userId]);
    if (!u.rows[0]) return;
    await sendMail({ to: u.rows[0].email, subject, text: 'Hi ' + u.rows[0].name + ',\n\n' + text + '\n\nFoodBridge' });
  } catch (err) {
    console.error('Notification failed:', err.message);
  }
}

// Locks the claim and its listing so two decisions can't collide.
async function loadClaim(client, claimId) {
  const r = await client.query(
    `SELECT c.id, c.status, c.quantity, c.listing_id, c.recipient_id,
            l.vendor_id, l.title, l.status AS listing_status
     FROM claims c JOIN food_listings l ON l.id = c.listing_id
     WHERE c.id = $1 FOR UPDATE OF c, l`,
    [claimId]
  );
  if (!r.rows[0]) throw fail(404, 'Claim not found');
  return r.rows[0];
}

// Runs one action in a transaction. The action may return { notify: [{ userId, subject, text }], ...extraJson }.
async function runAction(req, res, okMessage, action) {
  const claimId = Number(req.params.id);
  if (!Number.isInteger(claimId) || claimId < 1) return res.status(404).json({ message: 'Claim not found' });

  const client = await pool.connect();
  let out;
  try {
    await client.query('BEGIN');
    const claim = await loadClaim(client, claimId);
    out = (await action(client, claim)) || {};
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.http) return res.status(err.http).json({ message: err.message });
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
  const { notify = [], ...extra } = out;
  res.json({ message: okMessage, ...extra });
  notify.forEach((n) => notifyRecipient(n.userId, n.subject, n.text));
}

function ownClaimOrFail(claim, req) {
  if (claim.vendor_id !== req.user.id) throw fail(403, 'You can only manage claims on your own listings');
}

// PATCH /api/claims/:id/approve
// Approving marks the listing Claimed, and every other pending claim on it is rejected automatically.
exports.approveClaim = (req, res) =>
  runAction(req, res, 'Claim approved', async (client, claim) => {
    ownClaimOrFail(claim, req);
    if (claim.status !== 'pending') throw fail(409, 'Only a pending claim can be approved');
    if (claim.listing_status !== 'available' && claim.listing_status !== 'claimed') {
      throw fail(409, 'This listing is no longer open');
    }

    await client.query("UPDATE claims SET status = 'approved' WHERE id = $1", [claim.id]);

    const others = await client.query(
      `UPDATE claims SET status = 'rejected'
       WHERE listing_id = $1 AND status = 'pending' AND id <> $2
       RETURNING recipient_id, quantity`,
      [claim.listing_id, claim.id]
    );
    const giveBack = others.rows.reduce((sum, o) => sum + o.quantity, 0);
    await client.query(
      "UPDATE food_listings SET status = 'claimed', quantity = quantity + $1 WHERE id = $2",
      [giveBack, claim.listing_id]
    );

    return {
      notify: [
        {
          userId: claim.recipient_id,
          subject: 'Your claim was approved',
