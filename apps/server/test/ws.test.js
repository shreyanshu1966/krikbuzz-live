import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { bowlBall, createNotifier, createPool } from '@krikbuzz/store';
import pg from 'pg';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';

// Live updates over a real port. Like api.test.js, each run makes and drops its own database.
// Set TEST_REDIS_URL to also test two servers passing balls through Redis.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const REDIS_URL = process.env.TEST_REDIS_URL;
const dbName = `krikbuzz_ws_${process.pid}`;
const secret = 'test-secret-that-is-at-least-32-characters';
let db;
const apps = [];

async function onServer(sql) {
  const client = new pg.Client({ connectionString: SERVER_URL });
  await client.connect();
  await client.query(sql);
  await client.end();
}

// pollMs is long on purpose: a ball that arrives fast came from a nudge, not the timer.
async function startServer({ pollMs = 60_000, notifier = null } = {}) {
  const app = buildApp({ db, config: { jwtSecret: secret, pollMs }, notifier });
  await app.listen({ port: 0, host: '127.0.0.1' });
  apps.push(app);
  return { app, port: app.server.address().port };
}

let matchCount = 0;
async function newMatch() {
  matchCount += 1;
  const id = `ws${matchCount}`;
  await db.query('INSERT INTO matches (id, team_a, team_b) VALUES ($1, $2, $3)', [id, 'Mumbai Mavericks', 'Chennai Chargers']);
  return id;
}

async function bowl(matchId, count, app) {
  for (let i = 0; i < count; i += 1) {
    await bowlBall(db, matchId);
    app?.hub.nudge(matchId);
  }
}

// Opens a socket and records every message. Resolves once it is open.
function listen(port, query) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?${new URLSearchParams(query)}`);
  const messages = [];
  const fan = { ws, messages, closed: null };
  fan.balls = () => messages.filter((m) => m.type === 'ball').map((m) => m.seq);
  fan.until = async (check, ms = 3000) => {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error(`Timed out. Got: ${JSON.stringify(fan.balls())}`);
      await sleep(10);
    }
  };
  ws.on('message', (data) => messages.push({ ...JSON.parse(data), receivedAt: Date.now() }));
  ws.on('close', (code) => {
    fan.closed = code;
  });
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(fan));
    ws.once('unexpected-response', (req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.once('error', reject);
  });
}

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

before(async () => {
  await onServer(`CREATE DATABASE ${dbName}`);
  const url = new URL(SERVER_URL);
  url.pathname = `/${dbName}`;
  db = createPool(url.href);
  await migrate(db);
});

after(async () => {
  for (const app of apps) await app.close();
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS ${dbName}`);
});

test('a reconnecting fan gets every missed ball once, in order, then live balls', async () => {
  const { app, port } = await startServer();
  const matchId = await newMatch();
  await bowl(matchId, 20);

  const fan = await listen(port, { matchId, since: 5 });
  await fan.until(() => fan.balls().length === 15);
  assert.equal(fan.messages[0].type, 'hello');
  assert.equal(fan.messages[0].lastSeq, 20);

  await bowl(matchId, 5, app);
  await fan.until(() => fan.balls().length === 20);
  assert.deepEqual(fan.balls(), range(6, 25));
  fan.ws.close();
});

test('fans who connect while balls are arriving miss nothing and see no repeats', async () => {
  const { app, port } = await startServer();
  const matchId = await newMatch();
  await bowl(matchId, 10);

  // Bowl 40 more as fast as possible while fans join at different moments with different "since".
  const bowling = bowl(matchId, 40, app);
  const fans = [];
  for (let i = 0; i < 12; i += 1) {
    fans.push(listen(port, { matchId, since: i * 3 }));
    await sleep(15);
  }
  await bowling;
  const joined = await Promise.all(fans);
  for (const [i, fan] of joined.entries()) {
    await fan.until(() => fan.balls().at(-1) === 50);
    assert.deepEqual(fan.balls(), range(i * 3 + 1, 50), `fan ${i}`);
    fan.ws.close();
  }
});

test('without "since" a fan gets live balls only', async () => {
  const { app, port } = await startServer();
  const matchId = await newMatch();
  await bowl(matchId, 8);
  const fan = await listen(port, { matchId });
  await fan.until(() => fan.messages.length === 1);
  await bowl(matchId, 2, app);
  await fan.until(() => fan.balls().length === 2);
  assert.deepEqual(fan.balls(), [9, 10]);
  fan.ws.close();
});

test('new balls are found by the timer when no nudge comes', async () => {
  const { port } = await startServer({ pollMs: 100 });
  const matchId = await newMatch();
  const fan = await listen(port, { matchId, since: 0 });
  await bowl(matchId, 3); // no nudge
  await fan.until(() => fan.balls().length === 3, 2000);
  assert.deepEqual(fan.balls(), [1, 2, 3]);
  fan.ws.close();
});

test('an unknown match is refused with code 4004, and bad input with HTTP 400', async () => {
  const { port } = await startServer();
  const fan = await listen(port, { matchId: 'nope', since: 0 });
  await fan.until(() => fan.closed !== null);
  assert.equal(fan.closed, 4004);
  assert.deepEqual(fan.messages.map((m) => m.type), ['error']);

  await assert.rejects(listen(port, { matchId: 'ws1', since: -1 }), /HTTP 400/);
  await assert.rejects(listen(port, { matchId: 'ws1', since: 'abc' }), /HTTP 400/);
  await assert.rejects(listen(port, { since: 0 }), /HTTP 400/);
});

test('the simulate route pushes balls to fans', async () => {
  const { app, port } = await startServer();
  const matchId = await newMatch();
  const fan = await listen(port, { matchId, since: 0 });
  await db.query("INSERT INTO users (email, name, password_hash, role) VALUES ('admin@ws.test', 'Admin', 'x', 'admin')");
  const { rows } = await db.query("SELECT id FROM users WHERE email = 'admin@ws.test'");
  const { default: jwt } = await import('jsonwebtoken');
  const token = jwt.sign({}, secret, { subject: rows[0].id, expiresIn: '1m' });
  const res = await app.inject({ method: 'POST', url: `/api/matches/${matchId}/simulate`, payload: { balls: 6 }, headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
  await fan.until(() => fan.balls().length === 6, 1000);
  fan.ws.close();
});

test('two servers: a ball saved anywhere reaches fans on both within a second (Redis)', { skip: !REDIS_URL && 'set TEST_REDIS_URL' }, async () => {
  const notifiers = [createNotifier(REDIS_URL, {}), createNotifier(REDIS_URL, {}), createNotifier(REDIS_URL, {})];
  try {
    const a = await startServer({ notifier: notifiers[0] });
    const b = await startServer({ notifier: notifiers[1] });
    const worker = notifiers[2];
    const matchId = await newMatch();
    const fans = await Promise.all([a, b, a, b].map(({ port }) => listen(port, { matchId, since: 0 })));
    await sleep(300); // let the subscribers connect

    for (let i = 0; i < 5; i += 1) {
      const { ball } = await bowlBall(db, matchId);
      await worker.publish(matchId, ball.seq); // what the worker does
      await sleep(50);
    }
    for (const fan of fans) {
      await fan.until(() => fan.balls().length === 5, 1500);
      assert.deepEqual(fan.balls(), [1, 2, 3, 4, 5]);
      for (const m of fan.messages.filter((x) => x.type === 'ball')) {
        assert.ok(m.receivedAt - new Date(m.at).getTime() < 1000, `ball ${m.seq} took too long`);
      }
      fan.ws.close();
    }
  } finally {
    for (const n of notifiers) await n.close();
  }
});

test('a fan whose missed balls are older than the replay window is told to reload', async () => {
  const { app, port } = await startServer();
  const matchId = await newMatch();
  await bowl(matchId, 30, app);
  // As if the oldest 10 had aged out.
  await db.query('DELETE FROM balls WHERE match_id = $1 AND seq <= 10', [matchId]);

  const late = await listen(port, { matchId, since: 3 });
  await late.until(() => late.balls().length === 20);
  const hello = late.messages[0];
  assert.deepEqual([hello.type, hello.oldestSeq, hello.truncated], ['hello', 11, true]);
  assert.deepEqual(late.balls(), range(11, 30)); // everything that is still kept, in order

  const fine = await listen(port, { matchId, since: 15 });
  await fine.until(() => fine.balls().length === 15);
  assert.equal(fine.messages[0].truncated, false);
  late.ws.close();
  fine.ws.close();

  // The REST route says the same.
  const res = await app.inject({ url: `/api/matches/${matchId}/balls?since=3` });
  const body = res.json();
  assert.deepEqual([body.oldestSeq, body.lastSeq, body.truncated, body.balls[0].seq], [11, 30, true, 11]);
  assert.equal((await app.inject({ url: `/api/matches/${matchId}/balls?since=10` })).json().truncated, false);
});
