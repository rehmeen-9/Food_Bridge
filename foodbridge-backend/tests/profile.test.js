require('dotenv').config();
const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/config/db');

const RUN = Date.now();
const userA = { name: 'Profile A', username: `proa${RUN}`, email: `proa${RUN}@autotest.com`, password: 'Password123', role: 'vendor' };
const userB = { name: 'Profile B', username: `prob${RUN}`, email: `prob${RUN}@autotest.com`, password: 'Password123', role: 'recipient' };
let tokenA, tokenB;
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  const a = await request(app).post('/api/auth/register').send(userA);
  const b = await request(app).post('/api/auth/register').send(userB);
  if (!a.body.token || !b.body.token) console.log('REGISTER FAILED:', a.status, a.body, b.status, b.body);
  tokenA = a.body.token;
  tokenB = b.body.token;
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@autotest.com'");
  await pool.end();
});

describe('View profile', () => {
  test('TC-PRF-01 no token returns 401', async () => {
    expect((await request(app).get('/api/users/me')).status).toBe(401);
  });
  test('TC-PRF-02 returns own profile without password data', async () => {
    const res = await request(app).get('/api/users/me').set(bearer(tokenA));
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe(userA.username);
    expect(res.body.user.email).toBe(userA.email);
    expect(res.body.user.role).toBe('vendor');
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.body.user.token_version).toBeUndefined();
  });
});

describe('Edit profile', () => {
  const put = (token, body) => request(app).put('/api/users/me').set(bearer(token)).send(body);

  test('TC-PRF-03 no token returns 401', async () => {
    expect((await request(app).put('/api/users/me').send({ name: 'X' })).status).toBe(401);
  });
  test('TC-PRF-04 valid changes are saved and returned', async () => {
    const res = await put(tokenA, { name: 'New Name', phone: '+92 300 1234567', address: 'Clifton, Karachi' });
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('New Name');
    expect(res.body.user.phone).toBe('+92 300 1234567');
    expect(res.body.user.address).toBe('Clifton, Karachi');
  });
  test('TC-PRF-05 updated information is visible when the profile is viewed again', async () => {
    const res = await request(app).get('/api/users/me').set(bearer(tokenA));
    expect(res.body.user.name).toBe('New Name');
    expect(res.body.user.address).toBe('Clifton, Karachi');
  });
  test('TC-PRF-06 empty name returns 400', async () => {
    expect((await put(tokenA, { name: '   ' })).status).toBe(400);
  });
  test.each(['ab', 'has space', 'bad!chars', 'a'.repeat(31)])('TC-PRF-07 invalid username "%s" returns 400', async (username) => {
    expect((await put(tokenA, { username })).status).toBe(400);
  });
  test('TC-PRF-08 username taken by another user returns 409 (case-insensitive)', async () => {
    const res = await put(tokenB, { username: userA.username.toUpperCase() });
    expect(res.status).toBe(409);
  });
  test('TC-PRF-09 own username can be kept or re-cased, and a new one can be set', async () => {
    expect((await put(tokenA, { username: userA.username.toUpperCase() })).status).toBe(200);
    const res = await put(tokenA, { username: `newa${RUN}` });
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe(`newa${RUN}`);
  });
  test('TC-PRF-10 email, role, password and id in the request are ignored', async () => {
    const res = await put(tokenA, { name: 'Still Me', email: `hacker${RUN}@autotest.com`, role: 'recipient', id: 99999, password_hash: 'x' });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(userA.email);
    expect(res.body.user.role).toBe('vendor');
    expect(res.body.user.id).not.toBe(99999);
  });
  test('TC-PRF-11 invalid phone returns 400', async () => {
    expect((await put(tokenA, { phone: 'abc' })).status).toBe(400);
  });
  test('TC-PRF-12 phone and address can be cleared', async () => {
    const res = await put(tokenA, { phone: '', address: '' });
    expect(res.status).toBe(200);
    expect(res.body.user.phone).toBeNull();
    expect(res.body.user.address).toBeNull();
  });
  test('TC-PRF-13 request with no editable fields returns 400', async () => {
    expect((await put(tokenA, {})).status).toBe(400);
  });
  test('TC-PRF-14 editing one profile does not change another user', async () => {
    const res = await request(app).get('/api/users/me').set(bearer(tokenB));
    expect(res.body.user.name).toBe('Profile B');
    expect(res.body.user.username).toBe(userB.username);
  });
  test('TC-PRF-15 user can still log in with the new username and old password', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: `newa${RUN}`, password: userA.password });
    expect(res.status).toBe(200);
  });
});
