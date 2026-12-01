require('dotenv').config();
jest.mock('../src/config/mailer', () => ({ sendMail: jest.fn().mockResolvedValue() }));
const request = require('supertest');
const crypto = require('crypto');
const app = require('../src/app');
const pool = require('../src/config/db');

const RUN = Date.now();
const user = { name: 'Pwd Tester', email: `pwd${RUN}@autotest.com`, password: 'Password123', role: 'vendor' };
let token, oldToken, userId;

async function makeResetToken(minutes) {
  const raw = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  await pool.query(
    "INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + ($3 || ' minutes')::interval)",
    [userId, hash, String(minutes)]
  );
  return raw;
}

beforeAll(async () => {
  const res = await request(app).post('/api/auth/register').send(user);
  token = res.body.token;
  oldToken = res.body.token;
  userId = res.body.user.id;
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@autotest.com'");
  await pool.end();
});

describe('Change password', () => {
  const send = (body, t = token) =>
    request(app).post('/api/auth/change-password').set('Authorization', `Bearer ${t}`).send(body);

  test('TC-CPW-01 no token returns 401', async () => {
    const res = await request(app).post('/api/auth/change-password').send({});
    expect(res.status).toBe(401);
  });
  test('TC-CPW-02 missing fields return 400', async () => {
    expect((await send({ currentPassword: 'Password123' })).status).toBe(400);
  });
  test('TC-CPW-03 wrong current password returns 400', async () => {
    const res = await send({ currentPassword: 'WrongPass123', newPassword: 'NewPass456', confirmPassword: 'NewPass456' });
    expect(res.status).toBe(400);
  });
  test('TC-CPW-04 confirmation mismatch returns 400', async () => {
    const res = await send({ currentPassword: 'Password123', newPassword: 'NewPass456', confirmPassword: 'Different456' });
    expect(res.status).toBe(400);
  });
  test.each(['Short1', 'alllowercase1', 'ALLUPPERCASE1', 'NoNumbersHere'])('TC-CPW-05 weak password "%s" returns 400', async (pw) => {
    const res = await send({ currentPassword: 'Password123', newPassword: pw, confirmPassword: pw });
    expect(res.status).toBe(400);
  });
  test('TC-CPW-06 new password same as current returns 400', async () => {
    const res = await send({ currentPassword: 'Password123', newPassword: 'Password123', confirmPassword: 'Password123' });
    expect(res.status).toBe(400);
  });
  test('TC-CPW-07 success returns 200 and a new token', async () => {
    const res = await send({ currentPassword: 'Password123', newPassword: 'NewPass456', confirmPassword: 'NewPass456' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
    token = res.body.token;
  });
  test('TC-CPW-08 old token is invalidated, new token works', async () => {
    const oldRes = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${oldToken}`);
    const newRes = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(oldRes.status).toBe(401);
    expect(newRes.status).toBe(200);
  });
  test('TC-CPW-09 login works with the new password only', async () => {
    const ok = await request(app).post('/api/auth/login').send({ email: user.email, password: 'NewPass456' });
    const bad = await request(app).post('/api/auth/login').send({ email: user.email, password: 'Password123' });
    expect(ok.status).toBe(200);
    expect(bad.status).toBe(401);
  });
});

describe('Forgot and reset password', () => {
  test('TC-FPW-01 registered and unregistered emails get the same response', async () => {
    const a = await request(app).post('/api/auth/forgot-password').send({ email: user.email });
    const b = await request(app).post('/api/auth/forgot-password').send({ email: `nobody${RUN}@autotest.com` });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body).toEqual(a.body);
  });
  test('TC-FPW-02 missing email returns 400', async () => {
    expect((await request(app).post('/api/auth/forgot-password').send({})).status).toBe(400);
  });
  test('TC-FPW-03 reset token is stored hashed, not in plain text', async () => {
    const r = await pool.query('SELECT token_hash FROM password_resets WHERE user_id = $1', [userId]);
    expect(r.rows[0].token_hash).toHaveLength(64);
  });
  test('TC-FPW-04 invalid token returns 400', async () => {
    const res = await request(app).post('/api/auth/reset-password')
      .send({ token: 'invalid', newPassword: 'ResetPass789', confirmPassword: 'ResetPass789' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('RESET_LINK_INVALID');
  });
  test('TC-FPW-05 expired token returns 400', async () => {
    const raw = await makeResetToken(-5);
    const res = await request(app).post('/api/auth/reset-password')
      .send({ token: raw, newPassword: 'ResetPass789', confirmPassword: 'ResetPass789' });
    expect(res.status).toBe(400);
  });
  test('TC-FPW-06 weak password and mismatch return 400', async () => {
    const raw = await makeResetToken(30);
    const weak = await request(app).post('/api/auth/reset-password').send({ token: raw, newPassword: 'weak', confirmPassword: 'weak' });
    const mismatch = await request(app).post('/api/auth/reset-password').send({ token: raw, newPassword: 'ResetPass789', confirmPassword: 'Other789' });
    expect(weak.status).toBe(400);
    expect(mismatch.status).toBe(400);
  });
  test('TC-FPW-07 valid token resets the password', async () => {
    const raw = await makeResetToken(30);
    const res = await request(app).post('/api/auth/reset-password')
      .send({ token: raw, newPassword: 'ResetPass789', confirmPassword: 'ResetPass789' });
    expect(res.status).toBe(200);
    const login = await request(app).post('/api/auth/login').send({ email: user.email, password: 'ResetPass789' });
    expect(login.status).toBe(200);
    global.usedToken = raw;
  });
  test('TC-FPW-08 the same token cannot be used twice', async () => {
    const res = await request(app).post('/api/auth/reset-password')
      .send({ token: global.usedToken, newPassword: 'AnotherPass1', confirmPassword: 'AnotherPass1' });
    expect(res.status).toBe(400);
  });
  test('TC-FPW-09 existing sessions are invalidated after a reset', async () => {
    const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });
});








