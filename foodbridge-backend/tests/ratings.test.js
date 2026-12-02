require('dotenv').config({ quiet: true });
const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/config/db');

const RUN = Date.now();
const mk = (role, n) => ({ name: `Rate ${n}`, username: `rt${n}${RUN}`, email: `rt${n}${RUN}@autotest.com`, password: 'Password123', role });
const users = { vendor: mk('vendor', 'v'), recipient: mk('recipient', 'r'), other: mk('recipient', 'o') };
const tok = {}, id = {};
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

async function makeClaim(status) {
  const l = await pool.query(
    `INSERT INTO food_listings (vendor_id, title, food_type, quantity, pickup_start, expiry_time, pickup_address, status)
     VALUES ($1, $2, 'Bakery', 5, NOW() - INTERVAL '3 hours', NOW() + INTERVAL '60 minutes', 'Test street', $3)
     RETURNING id`,
    [id.vendor, `Rate bread ${RUN}`, status === 'completed' ? 'completed' : 'claimed']
  );
  const c = await pool.query(
    `INSERT INTO claims (listing_id, recipient_id, quantity, status) VALUES ($1, $2, 1, $3) RETURNING id`,
    [l.rows[0].id, id.recipient, status]
  );
  return c.rows[0].id;
}
const review = (claimId, who, body) =>
  request(app).post(`/api/claims/${claimId}/review`).set(bearer(tok[who])).send(body);

beforeAll(async () => {
  for (const k of Object.keys(users)) {
    const r = await request(app).post('/api/auth/register').send(users[k]);
    if (!r.body.token) console.log('REGISTER FAILED:', k, r.status, r.body);
    tok[k] = r.body.token;
    id[k] = r.body.user.id;
  }
});

afterAll(async () => {
  const ids = Object.values(id);
  await pool.query('DELETE FROM ratings WHERE rater_id = ANY($1) OR ratee_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM claims WHERE recipient_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM food_listings WHERE vendor_id = ANY($1)', [ids]);
  await pool.query("DELETE FROM users WHERE email LIKE '%@autotest.com'");
  await pool.end();
});

describe('Rate vendor', () => {
  let done;
  beforeAll(async () => { done = await makeClaim('completed'); });

  test('TC-RATE-01 recipient can rate the vendor after a completed pickup', async () => {
    const res = await review(done, 'recipient', { score: 4, comment: 'Great food' });
    expect(res.status).toBe(200);
    const row = (await pool.query('SELECT score, ratee_id FROM ratings WHERE claim_id = $1 AND rater_id = $2', [done, id.recipient])).rows[0];
    expect(row.score).toBe(4);
    expect(row.ratee_id).toBe(id.vendor);
  });
  test('TC-RATE-02 a second rating on the same claim is rejected', async () => {
    const res = await review(done, 'recipient', { score: 1 });
    expect(res.status).toBe(409);
  });
  test('TC-RATE-03 the original rating is unchanged after a second attempt', async () => {
    const row = (await pool.query('SELECT score FROM ratings WHERE claim_id = $1 AND rater_id = $2', [done, id.recipient])).rows[0];
    expect(row.score).toBe(4);
  });
  test('TC-RATE-04 there is no way to edit a rating', async () => {
    const put = await request(app).put(`/api/claims/${done}/review`).set(bearer(tok.recipient)).send({ score: 5 });
    const patch = await request(app).patch(`/api/claims/${done}/review`).set(bearer(tok.recipient)).send({ score: 5 });
    expect([404, 405]).toContain(put.status);
    expect([404, 405]).toContain(patch.status);
  });
  test('TC-RATE-05 cannot rate a claim that is still pending', async () => {
    const c = await makeClaim('pending');
    expect((await review(c, 'recipient', { score: 5 })).status).toBe(409);
  });
  test('TC-RATE-06 cannot rate a claim that is only approved', async () => {
    const c = await makeClaim('approved');
    expect((await review(c, 'recipient', { score: 5 })).status).toBe(409);
  });
  test.each([[0], [6], [3.5], ['abc'], [null], [-1]])('TC-RATE-07 score %p is rejected', async (score) => {
    const c = await makeClaim('completed');
    expect((await review(c, 'recipient', { score })).status).toBe(400);
  });
  test('TC-RATE-08 a missing score is rejected', async () => {
    const c = await makeClaim('completed');
    expect((await review(c, 'recipient', {})).status).toBe(400);
  });
  test('TC-RATE-09 scores 1 and 5 are accepted', async () => {
    for (const score of [1, 5]) {
      const c = await makeClaim('completed');
      expect((await review(c, 'recipient', { score })).status).toBe(200);
    }
  });
  test('TC-RATE-10 a comment over 300 characters is rejected', async () => {
    const c = await makeClaim('completed');
    expect((await review(c, 'recipient', { score: 3, comment: 'x'.repeat(301) })).status).toBe(400);
  });
  test('TC-RATE-11 a recipient who was not on the claim cannot rate it', async () => {
    const c = await makeClaim('completed');
    expect((await review(c, 'other', { score: 5 })).status).toBe(403);
  });
  test('TC-RATE-12 the vendor and the recipient can each rate once on the same claim', async () => {
    const c = await makeClaim('completed');
    expect((await review(c, 'recipient', { score: 5 })).status).toBe(200);
    expect((await review(c, 'vendor', { score: 3 })).status).toBe(200);
    expect((await review(c, 'vendor', { score: 4 })).status).toBe(409);
  });
  test('TC-RATE-13 an unauthenticated request is rejected', async () => {
    const res = await request(app).post(`/api/claims/${done}/review`).send({ score: 5 });
    expect(res.status).toBe(401);
  });
  test('TC-RATE-14 My claims shows the score the recipient gave', async () => {
    const res = await request(app).get('/api/claims/mine').set(bearer(tok.recipient));
    expect(res.status).toBe(200);
    const row = res.body.claims.find((c) => c.id === done);
    expect(row.my_review).toBe(4);
  });
});
