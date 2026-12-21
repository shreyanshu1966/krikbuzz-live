import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createPool } from '@krikbuzz/store';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { buildApp } from '../src/app.js';
import { ensureAdmin, migrate } from '../src/migrate.js';

// Each run makes its own database and drops it at the end, so your dev data is safe.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const config = { jwtSecret: 'test-secret-that-is-at-least-32-characters' };
const dbName = `krikbuzz_test_${process.pid}`;
let db;
let app;

async function onServer(sql) {
  const client = new pg.Client({ connectionString: SERVER_URL });
  await client.connect();
  await client.query(sql);
  await client.end();
}

before(async () => {
  await onServer(`CREATE DATABASE ${dbName}`);
  const url = new URL(SERVER_URL);
  url.pathname = `/${dbName}`;
  db = createPool(url.href);
  await migrate(db);
  app = buildApp({ db, config });
});

after(async () => {
  await app?.close();
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS ${dbName}`);
});

const post = (url, payload, token) =>
  app.inject({ method: 'POST', url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
const signup = (email, extra = {}) =>
  post('/api/auth/signup', { email, password: 'secret123', name: 'Asha', ...extra });

test('health returns exactly the agreed body', async () => {
  const res = await app.inject('/api/health');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: 'ok' });
});

test('running migrations twice is safe', async () => {
  await migrate(db);
});

test('a fan can sign up and log in, and the hash is never returned', async () => {
  const created = await signup('Fan@Example.com');
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().user.email, 'fan@example.com');
  assert.ok(created.json().token);

  const login = await post('/api/auth/login', { email: 'fan@example.com', password: 'secret123' });
  assert.equal(login.statusCode, 200);
  assert.deepEqual(login.json().user, created.json().user);
  assert.ok(!login.body.includes('argon2'));
});

test('an email can be used once, even by simultaneous sign-ups', async () => {
  const results = await Promise.all([1, 2, 3, 4].map(() => signup('race@example.com')));
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [201, 409, 409, 409]);
});

test('a wrong password and an unknown email get the same reply', async () => {
  await signup('known@example.com');
  const wrong = await post('/api/auth/login', { email: 'known@example.com', password: 'nope' });
  const unknown = await post('/api/auth/login', { email: 'nobody@example.com', password: 'nope' });
  assert.equal(wrong.statusCode, 401);
  assert.equal(unknown.statusCode, 401);
  assert.equal(wrong.body, unknown.body);
});

test('bad input gets 400', async () => {
  assert.equal((await signup('not-an-email')).statusCode, 400);
  assert.equal((await signup('short@example.com', { password: '123' })).statusCode, 400);
  assert.equal((await post('/api/auth/login', {})).statusCode, 400);
  assert.equal((await post('/api/auth/login')).statusCode, 400);
});

test('asking for the admin role at sign-up still creates a fan', async () => {
  const res = await signup('sneaky@example.com', { role: 'admin' });
  assert.equal(res.json().user.role, 'fan');
});
