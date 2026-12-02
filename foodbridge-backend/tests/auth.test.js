require('dotenv').config();
const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const pool = require('../src/config/db');
const { authenticate, authorizeRoles } = require('../src/middleware/auth');

const RUN = Date.now();
const vendor = { name: 'Test Vendor', username:`vendor${RUN}`, email: `vendor${RUN}@autotest.com`, password: 'Password123', role: 'vendor' };
const recipient = { name: 'Test Recipient', username: `recipient${RUN}`, email: `recipient${RUN}@autotest.com`, password: 'Password123', role: 'recipient' };
let vendorToken, recipientToken;
const user = { name: 'Pwd Tester', username: `pwd${RUN}`, email: `pwd${RUN}@autotest.com`, password: 'Password123', role: 'vendor' };
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE '%@autotest.com'");
  await pool.end();
});

describe('Server', () => {
  test('TC-SRV-01 GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
  test('TC-SRV-02 unknown route returns 404', async () => {
    const res = await request(app).get('/does-not-exist');
    expect(res.status).toBe(404);
  });
  test('TC-SRV-03 invalid JSON returns 400', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{bad json');
    expect(res.status).toBe(400);
  });
});

describe('Database', () => {
  test('TC-DB-06 connection works', async () => {
    const r = await pool.query('SELECT NOW()');
    expect(r.rows.length).toBe(1);
  });
  test('TC-DB-05 role constraint rejects invalid role', async () => {
    await expect(
      pool.query("INSERT INTO users (name,email,password_hash,role) VALUES ('x','bad@autotest.com','h','donor')")
    ).rejects.toThrow();
  });
});

describe('Registration', () => {
  test('TC-REG-01 valid vendor registers, gets token, no password_hash', async () => {
    const res = await request(app).post('/api/auth/register').send(vendor);
    expect(res.status).toBe(201);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.role).toBe('vendor');
    expect(res.body.user.password_hash).toBeUndefined();
  });
  test('TC-REG-02 valid recipient registers', async () => {
    const res = await request(app).post('/api/auth/register').send(recipient);
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('recipient');
  });
  test('TC-REG-03 duplicate email returns 409', async () => {
    const res = await request(app).post('/api/auth/register').send(vendor);
    expect(res.status).toBe(409);
  });
  test('TC-REG-04 duplicate email with different case returns 409', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...vendor, email: vendor.email.toUpperCase() });
    expect(res.status).toBe(409);
  });
  test.each(['name', 'username', 'email', 'password', 'role'])('TC-REG-05 missing %s returns 400', async (field) => {
    const body = { ...vendor, email: `missing${field}${RUN}@autotest.com` };
    delete body[field];
    const res = await request(app).post('/api/auth/register').send(body);
    expect(res.status).toBe(400);
  });
  test('TC-REG-06 invalid email returns 400', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...vendor, email: 'notanemail' });
    expect(res.status).toBe(400);
  });
  test.each(['Pass1', 'password123', 'PASSWORD123', 'Password'])('TC-REG-07 weak password "%s" returns 400', async (pw) => {
    const res = await request(app).post('/api/auth/register').send({ ...vendor, email: `weak${pw}${RUN}@autotest.com`, password: pw });
    expect(res.status).toBe(400);
  });
  test.each(['admin', 'hacker', 'donor'])('TC-REG-08 role "%s" is rejected', async (role) => {
    const res = await request(app).post('/api/auth/register').send({ ...vendor, email: `role${role}${RUN}@autotest.com`, role });
    expect(res.status).toBe(400);
  });
  test('TC-REG-09 password is stored hashed and email lowercased', async () => {
    const r = await pool.query('SELECT email, password_hash FROM users WHERE email = $1', [vendor.email.toLowerCase()]);
    expect(r.rows[0].password_hash).not.toBe(vendor.password);
    expect(r.rows[0].password_hash.startsWith('$2')).toBe(true);
  });
  test('TC-REG-10 duplicate username with a different email returns 409', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...vendor, email: `other${RUN}@autotest.com` });
    expect(res.status).toBe(409);
  });
  test('TC-REG-11 duplicate username in a different case returns 409', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ ...vendor, username: vendor.username.toUpperCase(), email: `other2${RUN}@autotest.com` });
    expect(res.status).toBe(409);
  });
  test.each(['ab', 'has space', 'bad!chars', 'a'.repeat(31)])('TC-REG-12 invalid username "%s" returns 400', async (username) => {
    const res = await request(app).post('/api/auth/register')
      .send({ ...vendor, username, email: `badname${RUN}@autotest.com` });
    expect(res.status).toBe(400);
  });
});

describe('Login', () => {
  test('TC-LOG-01 valid login returns token and user', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: vendor.username, password: vendor.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.role).toBe('vendor');
    vendorToken = res.body.token;
    const r2 = await request(app).post('/api/auth/login').send({ username: recipient.username, password: recipient.password });
    recipientToken = r2.body.token;
  });
  test('TC-LOG-02 wrong password returns 401', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: vendor.username, password: 'WrongPass123' });
    expect(res.status).toBe(401);
  });
  test('TC-LOG-03 unknown email returns 401 with same message', async () => {
    const a = await request(app).post('/api/auth/login').send({ username: vendor.username, password: 'WrongPass123' });
    const b = await request(app).post('/api/auth/login').send({ username: `nobody${RUN}`, password: 'Password123' });
    expect(b.status).toBe(401);
    expect(b.body.message).toBe(a.body.message);
  });
  test('TC-LOG-04 missing email or password returns 400', async () => {
    const a = await request(app).post('/api/auth/login').send({ password: 'Password123' });
    const b = await request(app).post('/api/auth/login').send({ username: vendor.username });
    expect(a.status).toBe(400);
    expect(b.status).toBe(400);
  });
  test('TC-LOG-05 email is case-insensitive', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: vendor.username.toUpperCase(), password: vendor.password });
    expect(res.status).toBe(200);
  });
  test('TC-LOG-06 token payload has id, role, exp and no sensitive data', async () => {
    const p = jwt.decode(vendorToken);
    expect(p.id).toBeDefined();
    expect(p.role).toBe('vendor');
    expect(p.exp).toBeDefined();
    expect(p.email).toBeUndefined();
    expect(p.password_hash).toBeUndefined();
  });
  test('TC-LOG-07 logging in with the email instead of the username fails', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: vendor.email, password: vendor.password });
    expect(res.status).toBe(401);
  });
});

describe('Logout', () => {
  test('TC-OUT-01 valid token logs out', async () => {
    const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${vendorToken}`);
    expect(res.status).toBe(200);
  });
  test('TC-OUT-02 no token returns 401', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(401);
  });
  test('TC-OUT-03 garbage token returns 401', async () => {
    const res = await request(app).post('/api/auth/logout').set('Authorization', 'Bearer abc123');
    expect(res.status).toBe(401);
  });
  test('TC-OUT-04 expired token returns 401', async () => {
    const expired = jwt.sign({ id: 1, role: 'vendor' }, process.env.JWT_SECRET, { expiresIn: -10 });
    const res = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });
});

describe('RBAC middleware', () => {
  // Small throwaway app, so nothing temporary is added to app.js
  const rbacApp = express();
  rbacApp.get('/vendor-only', authenticate, authorizeRoles('vendor'), (req, res) => res.json({ ok: true }));

  test('TC-RBAC-01 no token returns 401', async () => {
    expect((await request(rbacApp).get('/vendor-only')).status).toBe(401);
  });
  test('TC-RBAC-02 garbage token returns 401', async () => {
    expect((await request(rbacApp).get('/vendor-only').set('Authorization', 'Bearer garbage')).status).toBe(401);
  });
  test('TC-RBAC-03 token without Bearer prefix returns 401', async () => {
    expect((await request(rbacApp).get('/vendor-only').set('Authorization', vendorToken)).status).toBe(401);
  });
  test('TC-RBAC-04 vendor token is allowed', async () => {
    const res = await request(rbacApp).get('/vendor-only').set('Authorization', `Bearer ${vendorToken}`);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
  test('TC-RBAC-05 recipient token gets 403', async () => {
    expect((await request(rbacApp).get('/vendor-only').set('Authorization', `Bearer ${recipientToken}`)).status).toBe(403);
  });
  test('TC-RBAC-06 tampered token returns 401', async () => {
    const parts = vendorToken.split('.');
    parts[1] = parts[1].slice(0, -2) + (parts[1].endsWith('AA') ? 'BB' : 'AA');
    expect((await request(rbacApp).get('/vendor-only').set('Authorization', `Bearer ${parts.join('.')}`)).status).toBe(401);
  });
  test('TC-RBAC-07 expired token returns 401', async () => {
    const expired = jwt.sign({ id: 1, role: 'vendor' }, process.env.JWT_SECRET, { expiresIn: -10 });
    expect((await request(rbacApp).get('/vendor-only').set('Authorization', `Bearer ${expired}`)).status).toBe(401);
  });
});
