import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createPool, getPushSubscriptions } from '@krikbuzz/store';
import pg from 'pg';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';

// Wicket alerts: who can subscribe, what addresses are accepted, and unsubscribing.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const config = { jwtSecret: 'test-secret-that-is-at-least-32-characters', pollMs: 60_000, vapidPublicKey: 'BTestPublicKey' };
const dbName = `krikbuzz_push_${process.pid}`;
let db;
let app;
let off; // a server without VAPID keys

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
  await db.query("INSERT INTO matches (id, team_a, team_b) VALUES ('p1', 'Mumbai Mavericks', 'Chennai Chargers')");
  app = buildApp({ db, config });
  off = buildApp({ db, config: { ...config, vapidPublicKey: null } });
});

after(async () => {
  await app?.close();
  await off?.close();
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS ${dbName}`);
});

const call = (server, method, url, { body, token } = {}) =>
  server.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });

let fans = 0;
async function newFan() {
  fans += 1;
  const res = await call(app, 'POST', '/api/auth/signup', { body: { email: `fan${fans}@push.test`, password: 'secret123', name: `Fan ${fans}` } });
  return res.json().token;
}

const keys = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
const subscription = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/test-${n}`, keys });

test('the public key is given out only when alerts are on', async () => {
  assert.deepEqual((await call(app, 'GET', '/api/push/key')).json(), { publicKey: 'BTestPublicKey' });
  assert.equal((await call(off, 'GET', '/api/push/key')).statusCode, 503);
});

test('subscribing needs a login, a known push service and a real match', async () => {
  assert.equal((await call(app, 'POST', '/api/matches/p1/push', { body: subscription(1) })).statusCode, 401);
  const token = await newFan();
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.test/x', 'not a url']) {
    const res = await call(app, 'POST', '/api/matches/p1/push', { token, body: { endpoint, keys } });
    assert.equal(res.statusCode, 400, endpoint);
  }
  assert.equal((await call(app, 'POST', '/api/matches/p1/push', { token, body: { ...subscription(1), keys: { p256dh: 'no spaces!', auth: 'x' } } })).statusCode, 400);
  assert.equal((await call(app, 'POST', '/api/matches/nope/push', { token, body: subscription(1) })).statusCode, 404);
  assert.equal((await call(off, 'POST', '/api/matches/p1/push', { token, body: subscription(1) })).statusCode, 503);
});

test('a fan subscribes, is found, and unsubscribes', async () => {
  const token = await newFan();
  const res = await call(app, 'POST', '/api/matches/p1/push', { token, body: subscription(2) });
  assert.equal(res.statusCode, 201);
  // The same browser again is one row, not two.
  await call(app, 'POST', '/api/matches/p1/push', { token, body: subscription(2) });
  assert.equal((await getPushSubscriptions(db, 'p1')).filter((s) => s.endpoint === subscription(2).endpoint).length, 1);

  const check = `/api/matches/p1/push?endpoint=${encodeURIComponent(subscription(2).endpoint)}`;
  assert.deepEqual((await call(app, 'GET', check, { token })).json(), { subscribed: true });
  // Another fan can't see or remove it.
  const other = await newFan();
  assert.deepEqual((await call(app, 'GET', check, { token: other })).json(), { subscribed: false });
  await call(app, 'DELETE', '/api/matches/p1/push', { token: other, body: { endpoint: subscription(2).endpoint } });
  assert.deepEqual((await call(app, 'GET', check, { token })).json(), { subscribed: true });

  await call(app, 'DELETE', '/api/matches/p1/push', { token, body: { endpoint: subscription(2).endpoint } });
  assert.deepEqual((await call(app, 'GET', check, { token })).json(), { subscribed: false });
});

test('a fan keeps at most 5 browsers', async () => {
  const token = await newFan();
  for (let n = 10; n < 17; n += 1) await call(app, 'POST', '/api/matches/p1/push', { token, body: subscription(n) });
  const kept = (await getPushSubscriptions(db, 'p1')).filter((s) => /test-1\d$/.test(s.endpoint));
  assert.equal(kept.length, 5);
});
