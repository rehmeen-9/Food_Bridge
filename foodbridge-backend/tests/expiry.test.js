require('dotenv').config();
const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/config/db');
const { expireOverdueListings } = require('../src/utils/expireListings');

const RUN = Date.now();
const vendor = { name: 'Exp Vendor', username: `expv${RUN}`, email: `expv${RUN}@autotest.com`, password: 'Password123', role: 'vendor' };
const recipient = { name: 'Exp Recipient', username: `expr${RUN}`, email: `expr${RUN}@autotest.com`, password: 'Password123', role: 'recipient' };
let vendorToken, recipientToken, vendorId;
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

// minutes > 0: pickup ends in the future; minutes < 0: pickup already ended
async function addListing(title, status, minutes) {
  const r = await pool.query(
    `INSERT INTO food_listings (vendor_id, title, food_type, quantity, pickup_start, expiry_time, pickup_address, status)
     VALUES ($1, $2, 'Bakery', 5, NOW() - INTERVAL '3 hours', NOW() + ($3 || ' minutes')::interval, 'Test street', $4)
     RETURNING id`,
    [vendorId, title, String(minutes), status]
  );
  return r.rows[0].id;
}
const statusOf = async (id) => (await pool.query('SELECT status FROM food_listings WHERE id = $1', [id])).rows[0].status;

beforeAll(async () => {
  const v = await request(app).post('/api/auth/register').send(vendor);
  const r = await request(app).post('/api/auth/register').send(recipient);
  if (!v.body.token || !r.body.token) console.log('REGISTER FAILED:', v.status, v.body, r.status, r.body);
  vendorToken = v.body.token;
  recipientToken = r.body.token;
  vendorId = v.body.user.id;
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@autotest.com'");
  await pool.end();
});

describe('Auto-expire listings', () => {
  let overdue, upcoming, claimed;
  beforeAll(async () => {
    overdue = await addListing(`Overdue bread ${RUN}`, 'available', -30);
    upcoming = await addListing(`Upcoming bread ${RUN}`, 'available', 60);
    claimed = await addListing(`Claimed bread ${RUN}`, 'claimed', -30);
  });

  test('TC-EXP-01 an available listing past its pickup end is marked expired', async () => {
    const count = await expireOverdueListings();
    expect(count).toBeGreaterThanOrEqual(1);
    expect(await statusOf(overdue)).toBe('expired');
  });
  test('TC-EXP-02 a listing still inside its pickup window stays available', async () => {
    expect(await statusOf(upcoming)).toBe('available');
  });
  test('TC-EXP-03 claimed listings are not expired automatically', async () => {
    expect(await statusOf(claimed)).toBe('claimed');
  });
  test('TC-EXP-04 recipient browse hides expired listings and shows active ones', async () => {
    const res = await request(app).get('/api/listings').set(bearer(recipientToken));
    expect(res.status).toBe(200);
    const titles = res.body.listings.map((l) => l.title);
    expect(titles).toContain(`Upcoming bread ${RUN}`);
    expect(titles).not.toContain(`Overdue bread ${RUN}`);
  });
  test('TC-EXP-05 vendor still sees the expired listing in My Listings', async () => {
    const res = await request(app).get('/api/listings/mine').set(bearer(vendorToken));
    expect(res.status).toBe(200);
    const row = res.body.listings.find((l) => l.id === overdue);
    expect(row).toBeDefined();
    expect(row.status).toBe('expired');
  });
  test('TC-EXP-06 expiry happens automatically when a request is made (no manual sweep)', async () => {
    const fresh = await addListing(`Fresh overdue ${RUN}`, 'available', -5);
    const res = await request(app).get('/api/listings/mine').set(bearer(vendorToken));
    const row = res.body.listings.find((l) => l.id === fresh);
    expect(row.status).toBe('expired');
  });
  test('TC-EXP-07 an expired listing cannot be claimed', async () => {
    const res = await request(app).get(`/api/listings/${overdue}`).set(bearer(recipientToken));
    expect(res.status).toBe(200);
    expect(res.body.listing.status).toBe('expired');
    expect(res.body.listing.can_claim).toBe(false);
  });
  test('TC-EXP-08 an expired listing cannot be edited', async () => {
    const res = await request(app).put(`/api/listings/${overdue}`).set(bearer(vendorToken)).send({ title: 'Changed' });
    expect(res.status).toBe(409);
  });
  test('TC-EXP-09 the vendor can remove an expired listing', async () => {
    const res = await request(app).delete(`/api/listings/${overdue}`).set(bearer(vendorToken));
    expect(res.status).toBe(200);
    const list = await request(app).get('/api/listings/mine').set(bearer(vendorToken));
    expect(list.body.listings.find((l) => l.id === overdue)).toBeUndefined();
  });
});
