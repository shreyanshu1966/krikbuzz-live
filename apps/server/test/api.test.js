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

test('10 wrong passwords lock that email for a while; others are not affected', async () => {
  await signup('guessed@example.com');
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await post('/api/auth/login', { email: 'guessed@example.com', password: `guess${i}` })).statusCode, 401);
  }
  // Now even the right password waits, so guessing can't go on.
  const locked = await post('/api/auth/login', { email: 'guessed@example.com', password: 'secret123' });
  assert.equal(locked.statusCode, 429);
  assert.ok(Number(locked.headers['retry-after']) > 0);
  // Unknown emails count the same way, so the reply shows nothing about who has an account.
  for (let i = 0; i < 10; i += 1) await post('/api/auth/login', { email: 'ghost@example.com', password: 'x' });
  assert.equal((await post('/api/auth/login', { email: 'ghost@example.com', password: 'x' })).statusCode, 429);
  // Another fan logs in as normal, and a right password clears old mistakes.
  await signup('fine@example.com');
  for (let i = 0; i < 3; i += 1) await post('/api/auth/login', { email: 'fine@example.com', password: 'nope' });
  assert.equal((await post('/api/auth/login', { email: 'fine@example.com', password: 'secret123' })).statusCode, 200);
  const { rows } = await db.query("SELECT count(*)::int AS n FROM login_failures WHERE email = 'fine@example.com'");
  assert.equal(rows[0].n, 0);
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
  const simulate = await post('/api/matches/demo/simulate', {}, res.json().token);
  assert.equal(simulate.statusCode, 403);
});

test('missing, forged and expired tokens get 401', async () => {
  const { user } = (await signup('tokens@example.com')).json();
  const forged = jwt.sign({}, 'another-secret-another-secret-another', { subject: user.id });
  const expired = jwt.sign({}, config.jwtSecret, { subject: user.id, expiresIn: -10 });
  const unsigned = jwt.sign({}, null, { subject: user.id, algorithm: 'none' });
  for (const token of [undefined, 'rubbish', forged, expired, unsigned]) {
    assert.equal((await post('/api/matches/demo/simulate', {}, token)).statusCode, 401);
  }
});

test('an admin passes the role check, and loses access as soon as the role changes', async () => {
  await ensureAdmin(db, 'admin@example.com', 'admin-secret');
  const login = await post('/api/auth/login', { email: 'admin@example.com', password: 'admin-secret' });
  const { token, user } = login.json();
  assert.equal(user.role, 'admin');
  assert.equal((await post('/api/matches/demo/simulate', {}, token)).statusCode, 200);
  await db.query("UPDATE users SET role = 'fan' WHERE id = $1", [user.id]);
  assert.equal((await post('/api/matches/demo/simulate', {}, token)).statusCode, 403);
});

test('matches always include the demo', async () => {
  const { matches } = (await app.inject('/api/matches')).json();
  assert.ok(matches.some((match) => match.id === 'demo'));
});

test('balls come back in order, after "since" only', async () => {
  await db.query("INSERT INTO matches (id, team_a, team_b) VALUES ('order', 'Mumbai Mavericks', 'Chennai Chargers')");
  for (const seq of [2, 1, 3]) {
    await db.query(
      `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, striker, non_striker, bowler)
       VALUES ('order', $1, 1, 1, 1, $1, 'A', 'B', 'C')`,
      [seq],
    );
  }
  const seqs = async (query) =>
    (await app.inject(`/api/matches/order/balls${query}`)).json().balls.map((ball) => ball.seq);
  assert.deepEqual(await seqs(''), [1, 2, 3]);
  assert.deepEqual(await seqs('?since=1'), [2, 3]);
  assert.deepEqual(await seqs('?since=3'), []);
  assert.equal((await app.inject('/api/matches/demo/balls?since=abc')).statusCode, 400);
  assert.equal((await app.inject('/api/matches/nope/balls')).statusCode, 404);
});

test('simultaneous simulate calls give an unbroken sequence and a matching score', async () => {
  await ensureAdmin(db, 'boss@example.com', 'admin-secret');
  const { token } = (await post('/api/auth/login', { email: 'boss@example.com', password: 'admin-secret' })).json();
  const { lastSeq } = (await app.inject('/api/matches/demo')).json();
  const replies = await Promise.all([1, 2, 3, 4].map(() => post('/api/matches/demo/simulate', { balls: 60 }, token)));
  assert.ok(replies.every((res) => res.statusCode === 200));

  const { balls } = (await app.inject(`/api/matches/demo/balls?since=${lastSeq}`)).json();
  assert.deepEqual(balls.map((ball) => ball.seq), balls.map((_, i) => lastSeq + 1 + i));
  assert.equal(balls.length, 240);

  // Add up the current innings from the raw balls and compare it with the scoreboard.
  const listed = (await app.inject('/api/matches')).json().matches.find((match) => match.id === 'demo');
  const all = (await app.inject('/api/matches/demo/balls')).json().balls;
  const now = all.filter((ball) => ball.cycle === listed.cycle && ball.innings === listed.innings);
  assert.equal(now.reduce((sum, ball) => sum + ball.runsBat + ball.extras, 0), listed.runs);
  assert.equal(now.filter((ball) => ball.wicketType).length, listed.wickets);

  assert.equal((await post('/api/matches/demo/simulate', { balls: 1000 }, token)).statusCode, 400);
  assert.equal((await post('/api/matches/nope/simulate', {}, token)).statusCode, 404);
});

test('simulated demo fans cannot log in', async () => {
  const { ensureDemoFans } = await import('@krikbuzz/store');
  const [fan] = await ensureDemoFans(db, ['Demo Fan']);
  const { rows } = await db.query('SELECT email FROM users WHERE id = $1', [fan.id]);
  for (const password of ['!', '', 'secret123']) {
    assert.equal((await post('/api/auth/login', { email: rows[0].email, password })).statusCode, 401);
  }
});
