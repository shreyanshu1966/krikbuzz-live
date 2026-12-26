import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { bucketFor, createMatch, nextBall, replay } from '@krikbuzz/engine';
import { bowlBall, createPool, loadMatch } from '@krikbuzz/store';
import pg from 'pg';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { createModerator } from '../src/moderation.js';
import { migrate } from '../src/migrate.js';

// Predictions, the leaderboard and chat. Like the other tests, it makes and drops its own database.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const config = { jwtSecret: 'test-secret-that-is-at-least-32-characters', pollMs: 60_000 };
const dbName = `krikbuzz_play_${process.pid}`;
let db;
let app;
let moderatorDown = false;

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
  // A stand-in for the AI check: "rubbish" is rejected, and it can be made to fail.
  const classify = async (text) => {
    if (moderatorDown) throw new Error('down');
    return /rubbish/i.test(text) ? { ok: false, reason: 'Please keep it friendly' } : { ok: true };
  };
  app = buildApp({ db, config, moderate: createModerator({ classify }) });
  await app.listen({ port: 0, host: '127.0.0.1' });
});

after(async () => {
  await app?.close();
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS ${dbName}`);
});

const call = (method, url, { body, token } = {}) =>
  app.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });

let fanCount = 0;
async function newFan(name = 'Fan') {
  fanCount += 1;
  const res = await call('POST', '/api/auth/signup', { body: { email: `fan${fanCount}@play.test`, password: 'secret123', name: `${name} ${fanCount}` } });
  return res.json().token;
}

let matchCount = 0;
async function newMatch() {
  matchCount += 1;
  const id = `play${matchCount}`;
  await db.query('INSERT INTO matches (id, team_a, team_b) VALUES ($1, $2, $3)', [id, 'Mumbai Mavericks', 'Chennai Chargers']);
  return id;
}

// Bowls until the given over of the first innings is complete.
async function bowlThroughOver(matchId, over) {
  for (;;) {
    const { score } = await loadMatch(db, matchId);
    const innings = score.innings[0];
    if (innings.legalBalls >= over * 6 || score.innings.length > 1) return score;
    await bowlBall(db, matchId);
  }
}

const predict = (matchId, token, body) => call('POST', `/api/matches/${matchId}/predictions`, { token, body });

test('predicting needs a login and a valid bucket', async () => {
  const matchId = await newMatch();
  assert.equal((await predict(matchId, null, { innings: 1, over: 1, bucket: '0-5' })).statusCode, 401);
  const token = await newFan();
  for (const body of [{ innings: 1, over: 1, bucket: '5-10' }, { innings: 3, over: 1, bucket: '0-5' }, { innings: 1, over: 21, bucket: '0-5' }, {}]) {
    assert.equal((await predict(matchId, token, body)).statusCode, 400, JSON.stringify(body));
  }
  assert.equal((await predict('nope', token, { innings: 1, over: 1, bucket: '0-5' })).statusCode, 404);
});

test('one prediction per fan per over, and it locks when the over starts', async () => {
  const matchId = await newMatch();
  const token = await newFan();
  const first = await predict(matchId, token, { innings: 1, over: 1, bucket: '6-10' });
  assert.equal(first.statusCode, 201);
  assert.equal(first.json().prediction.points, null);

  const again = await predict(matchId, token, { innings: 1, over: 1, bucket: '0-5' });
  assert.equal(again.statusCode, 409);
  assert.match(again.json().error, /already/);

  // Two at once from the same fan: still only one.
  const both = await Promise.all(['0-5', '11+'].map((bucket) => predict(matchId, token, { innings: 1, over: 2, bucket })));
  assert.deepEqual(both.map((r) => r.statusCode).sort(), [201, 409]);

  await bowlBall(db, matchId); // over 1 has started
  const late = await predict(matchId, await newFan(), { innings: 1, over: 1, bucket: '0-5' });
  assert.equal(late.statusCode, 409);
  assert.match(late.json().error, /started/);
});

test('100 simultaneous attempts by one fan save one prediction', async () => {
  const matchId = await newMatch();
  const token = await newFan();
  const buckets = ['0-5', '6-10', '11+'];
  const results = await Promise.all(Array.from({ length: 100 }, (_, i) => predict(matchId, token, { innings: 1, over: 1, bucket: buckets[i % 3] })));
  const codes = results.map((r) => r.statusCode);
  assert.equal(codes.filter((c) => c === 201).length, 1);
  assert.equal(codes.filter((c) => c === 409).length, 99);
  const { rows } = await db.query('SELECT count(*)::int AS n FROM predictions WHERE match_id = $1', [matchId]);
  assert.equal(rows[0].n, 1);
});

test('a prediction waiting while the first ball is saved is refused once that ball commits', async () => {
  const matchId = await newMatch();
  const token = await newFan();
  // Do by hand what bowlBall does, so we can hold its lock open.
  const worker = await db.connect();
  try {
    await worker.query('BEGIN');
    const { rows } = await worker.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
    const start = createMatch({ teamA: rows[0].team_a, teamB: rows[0].team_b, cycle: rows[0].cycle });
    const ball = nextBall(replay(start, []));

    let settled = false;
    const pending = predict(matchId, token, { innings: 1, over: 1, bucket: '0-5' }).finally(() => {
      settled = true;
    });
    await sleep(300);
    assert.equal(settled, false, 'the prediction waits for the ball being saved');

    await worker.query(
      `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, striker, non_striker, bowler, runs_bat, extras, extra_type, wicket_type, player_out)
       VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [matchId, ball.cycle, ball.innings, ball.over, ball.ballInOver, ball.striker, ball.nonStriker, ball.bowler, ball.runsBat, ball.extras, ball.extraType, ball.wicketType, ball.playerOut],
    );
    await worker.query('UPDATE matches SET last_seq = 1 WHERE id = $1', [matchId]);
    await worker.query('COMMIT');

    const res = await pending;
    assert.equal(res.statusCode, 409);
    assert.match(res.json().error, /started/);
  } finally {
    worker.release();
  }
});

test('predictions racing the first ball of their over give no errors, and every accepted one is scored', async () => {
  // The lock itself (FOR SHARE against the worker's FOR UPDATE) is explained in store/predictions.js.
  for (let round = 0; round < 15; round += 1) {
    const matchId = await newMatch();
    await bowlThroughOver(matchId, 1); // between overs 1 and 2
    const tokens = await Promise.all([1, 2, 3, 4].map(() => newFan()));
    const [results] = await Promise.all([
      Promise.all(tokens.map((token) => predict(matchId, token, { innings: 1, over: 2, bucket: '0-5' }))),
      bowlBall(db, matchId),
    ]);
    const accepted = results.filter((r) => r.statusCode === 201).length;
    await bowlThroughOver(matchId, 2);
    const { rows } = await db.query('SELECT count(*)::int AS n, count(points)::int AS scored FROM predictions WHERE match_id = $1', [matchId]);
    assert.equal(rows[0].n, accepted);
    assert.equal(rows[0].scored, accepted, 'every accepted prediction was scored');
    assert.ok(results.every((r) => [201, 409].includes(r.statusCode)));
  }
});

test('the over is scored 10, 3 or 0 by bucket, and the leaderboard ranks fans', async () => {
  const matchId = await newMatch();
  const fans = await Promise.all(['0-5', '6-10', '11+'].map(async (bucket) => ({ bucket, token: await newFan('Picker') })));
  for (const fan of fans) assert.equal((await predict(matchId, fan.token, { innings: 1, over: 1, bucket: fan.bucket })).statusCode, 201);

  const score = await bowlThroughOver(matchId, 1);
  const runs = score.innings[0].overs[0].runs;
  const actual = bucketFor(runs);
  const expected = { '0-5': { '0-5': 10, '6-10': 3, '11+': 0 }, '6-10': { '0-5': 3, '6-10': 10, '11+': 3 }, '11+': { '0-5': 0, '6-10': 3, '11+': 10 } }[actual];

  for (const fan of fans) {
    const mine = (await call('GET', `/api/matches/${matchId}/predictions`, { token: fan.token })).json().predictions;
    assert.equal(mine[0].overRuns, runs);
    assert.equal(mine[0].points, expected[fan.bucket], `${fan.bucket} when ${runs} were scored`);
  }

  const board = (await call('GET', `/api/matches/${matchId}/leaderboard`)).json();
  assert.equal(board.leaders.length, 3);
  assert.deepEqual(board.leaders.map((l) => l.points), [...Object.values(expected)].sort((a, b) => b - a));
  assert.equal(board.leaders[0].rank, 1);
  assert.equal(board.me, null);
  assert.ok(!JSON.stringify(board).includes('"id"'), 'user ids are not shown');

  const winner = fans.find((fan) => fan.bucket === actual);
  const mine = (await call('GET', `/api/matches/${matchId}/leaderboard`, { token: winner.token })).json();
  assert.equal(mine.me.points, 10);
  assert.equal(mine.me.you, true);
});

test('the all-time board keeps points when a new run starts; "this match" starts again', async () => {
  const matchId = await newMatch();
  const fan = await newFan('Keeper');
  assert.equal((await predict(matchId, fan, { innings: 1, over: 1, bucket: '6-10' })).statusCode, 201);
  const score = await bowlThroughOver(matchId, 1);
  const points = { '0-5': 3, '6-10': 10, '11+': 3 }[bucketFor(score.innings[0].overs[0].runs)];

  const board = async (query = '') => (await call('GET', `/api/matches/${matchId}/leaderboard${query}`, { token: fan })).json();
  assert.equal((await board()).scope, 'all');
  assert.equal((await board()).me.points, points);
  assert.equal((await board('?scope=match')).me.points, points);

  // A later run of the match, with the old predictions cleared away as deleteOldBalls does.
  await db.query('UPDATE matches SET cycle = cycle + 5 WHERE id = $1', [matchId]);
  await db.query('DELETE FROM predictions WHERE match_id = $1', [matchId]);
  assert.equal((await board('?scope=match')).me, null);
  assert.deepEqual([(await board()).me.points, (await board()).me.settled], [points, 1]);
});

const chat = (matchId, token, text) => call('POST', `/api/matches/${matchId}/chat`, { token, body: { text } });

test('chat needs a login and some text, and refused messages get 422', async () => {
  const matchId = await newMatch();
  assert.equal((await chat(matchId, null, 'hi')).statusCode, 401);
  const token = await newFan();
  assert.equal((await chat(matchId, token, '   ')).statusCode, 400);
  assert.equal((await chat(matchId, token, 'x'.repeat(281))).statusCode, 400);

  const ok = await chat(matchId, token, 'What a shot!');
  assert.equal(ok.statusCode, 201);
  assert.equal(ok.json().message.text, 'What a shot!');

  const byRule = await chat(matchId, token, 'buy now at www.spam.com');
  assert.equal(byRule.statusCode, 422);
  const byAi = await chat(matchId, token, 'what rubbish bowling');
  assert.equal(byAi.statusCode, 422);
  assert.match(byAi.json().error, /friendly/);

  const shown = (await call('GET', `/api/matches/${matchId}/chat`)).json().messages;
  assert.deepEqual(shown.map((m) => m.text), ['What a shot!']);
  const { rows } = await db.query("SELECT count(*)::int AS n FROM chat_messages WHERE match_id = $1 AND status = 'blocked'", [matchId]);
  assert.equal(rows[0].n, 2, 'blocked messages are kept for review');
});

test('5 messages per 10 seconds, even when sent all at once', async () => {
  const matchId = await newMatch();
  const token = await newFan();
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => chat(matchId, token, `message ${i}`)));
  const codes = results.map((r) => r.statusCode).sort();
  assert.deepEqual(codes, [201, 201, 201, 201, 201, 429, 429, 429, 429, 429]);
  const limited = results.find((r) => r.statusCode === 429);
  assert.ok(Number(limited.headers['retry-after']) >= 1);

  // Another fan is not affected.
  assert.equal((await chat(matchId, await newFan(), 'hello')).statusCode, 201);
});

test('if the moderator is down, the message is not shown and the fan is told to retry', async () => {
  const matchId = await newMatch();
  moderatorDown = true;
  try {
    const res = await chat(matchId, await newFan(), 'hello');
    assert.equal(res.statusCode, 503);
  } finally {
    moderatorDown = false;
  }
  assert.equal((await call('GET', `/api/matches/${matchId}/chat`)).json().messages.length, 0);
});

test('chat messages reach fans over the WebSocket; blocked ones never do', async () => {
  const matchId = await newMatch();
  const { port } = app.server.address();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${matchId}&since=0`);
  const got = [];
  ws.on('message', (data) => got.push(JSON.parse(data)));
  await new Promise((resolve) => ws.once('open', resolve));
  await sleep(100);

  const token = await newFan();
  await chat(matchId, token, 'first');
  await chat(matchId, token, 'what rubbish');
  await chat(matchId, token, 'second');
  const end = Date.now() + 2000;
  while (got.filter((m) => m.type === 'chat').length < 2 && Date.now() < end) await sleep(20);
  ws.close();

  const messages = got.filter((m) => m.type === 'chat');
  assert.deepEqual(messages.map((m) => m.text), ['first', 'second']);
  assert.ok(messages[0].id < messages[1].id);
  assert.ok(messages.every((m) => m.name && !('status' in m)));
});
