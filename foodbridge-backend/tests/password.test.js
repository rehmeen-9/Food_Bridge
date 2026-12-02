require('dotenv').config();
jest.mock('../src/config/mailer', () => ({ sendMail: jest.fn().mockResolvedValue() }));
const request = require('supertest');
const crypto = require('crypto');
const app = require('../src/app');
const pool = require('../src/config/db');
const { sendMail } = require('../src/config/mailer');

const RUN = Date.now();
const user = { name: 'Pwd Tester',username: `pwd${RUN}`, email: `pwd${RUN}@autotest.com`, password: 'Password123', role: 'vendor' };
let token, oldToken, userId;

const hashCode = (id, code) =>
  crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${id}:${code}`).digest('hex');

async function makeCode(minutes, code = '123456') {
  await pool.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [userId]);
  await pool.query(
    "INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + ($3 || ' minutes')::interval)",
    [userId, hashCode(userId, code), String(minutes)]
  );
  return code;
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
    const ok = await request(app).post('/api/auth/login').send({ username: user.username, password: 'NewPass456' });
    const bad = await request(app).post('/api/auth/login').send({ username: user.username, password: 'Password123' });
    expect(ok.status).toBe(200);
    expect(bad.status).toBe(401);
  });
});

describe('Forgot and reset password (email code)', () => {
  const reset = (body) => request(app).post('/api/auth/reset-password').send(body);
  const good = { newPassword: 'ResetPass789', confirmPassword: 'ResetPass789' };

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
  test('TC-FPW-03 code is stored as a keyed hash, not in plain text', async () => {
    const r = await pool.query('SELECT token_hash FROM password_resets WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [userId]);
    expect(r.rows[0].token_hash).toHaveLength(64);
  });
  test('TC-FPW-04 the email contains a 6-digit code and is sent only for registered emails', async () => {
    sendMail.mockClear();
    await request(app).post('/api/auth/forgot-password').send({ email: `nobody${RUN}@autotest.com` });
    expect(sendMail).not.toHaveBeenCalled();
    await request(app).post('/api/auth/forgot-password').send({ email: user.email });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].text).toMatch(/\b\d{6}\b/);
  });
  test('TC-FPW-05 wrong code returns 400 RESET_CODE_INVALID', async () => {
    await makeCode(15);
    const res = await reset({ email: user.email, code: '000000', ...good });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('RESET_CODE_INVALID');
  });
  test('TC-FPW-06 unknown email gets the same error as a wrong code', async () => {
    const a = await reset({ email: user.email, code: '000000', ...good });
    const b = await reset({ email: `nobody${RUN}@autotest.com`, code: '123456', ...good });
    expect(b.status).toBe(400);
    expect(b.body).toEqual(a.body);
  });
  test('TC-FPW-07 expired code returns 400', async () => {
    await makeCode(-5);
    expect((await reset({ email: user.email, code: '123456', ...good })).status).toBe(400);
  });
  test('TC-FPW-08 weak password, mismatch and bad code format return 400', async () => {
    await makeCode(15);
    const weak = await reset({ email: user.email, code: '123456', newPassword: 'weak', confirmPassword: 'weak' });
    const mismatch = await reset({ email: user.email, code: '123456', newPassword: 'ResetPass789', confirmPassword: 'Other789' });
    const format = await reset({ email: user.email, code: 'abcdef', ...good });
    expect(weak.status).toBe(400);
    expect(mismatch.status).toBe(400);
    expect(format.status).toBe(400);
  });
  test('TC-FPW-09 code is locked after 5 wrong attempts, even if the right code is then used', async () => {
    await makeCode(15, '654321');
    for (let i = 0; i < 5; i++) {
      await reset({ email: user.email, code: '000000', ...good });
    }
    const res = await reset({ email: user.email, code: '654321', ...good });
    expect(res.status).toBe(400);
  });
  test('TC-FPW-10 valid code resets the password and sends a notification', async () => {
    await makeCode(15);
    sendMail.mockClear();
    const res = await reset({ email: user.email, code: '123456', ...good });
    expect(res.status).toBe(200);
    const login = await request(app).post('/api/auth/login').send({ username: user.username, password: 'ResetPass789' });
    expect(login.status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].subject).toMatch(/changed/i);
  });
  test('TC-FPW-11 the same code cannot be used twice', async () => {
    const res = await reset({ email: user.email, code: '123456', newPassword: 'AnotherPass1', confirmPassword: 'AnotherPass1' });
    expect(res.status).toBe(400);
  });
  test('TC-FPW-12 existing sessions are invalidated after a reset', async () => {
    const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });
});
