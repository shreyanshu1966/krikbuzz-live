import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { AiUnavailable, REFUSAL } from '@krikbuzz/ai';
import { bowlBall, createPool, saveCommentary } from '@krikbuzz/store';
import pg from 'pg';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';

// "Ask the match", commentary lines and AI moderation, with a stand-in for the AI.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const config = { jwtSecret: 'test-secret-that-is-at-least-32-characters', pollMs: 60_000 };
const dbName = `krikbuzz_ai_${process.pid}`;
let db;
let app; // with the stand-in AI
let noAi; // without AI
let aiMode = 'ok';
const questions = [];

// Behaves like createAi() from @krikbuzz/ai, without the network.
const fakeAi = {
  model: 'fake',
  async ask(facts, question) {
    questions.push({ facts, question });
    if (aiMode === 'down') throw new Error('down');
    if (aiMode === 'budget') throw new AiUnavailable('used up');
    if (/weather/i.test(question)) return { answer: REFUSAL, grounded: false };
    return { answer: `${facts.innings[0].battingTeam} have ${facts.innings[0].runs}.`, grounded: true };
  },
  async classify(text) {
    if (aiMode === 'budget') throw new AiUnavailable('used up');
    return /rubbish/i.test(text) ? { ok: false, reason: 'Be kind' } : { ok: true };
  },
};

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
  await db.query("INSERT INTO matches (id, team_a, team_b) VALUES ('ai1', 'Mumbai Mavericks', 'Chennai Chargers')");
  for (let i = 0; i < 8; i += 1) await bowlBall(db, 'ai1');
  app = buildApp({ db, config, ai: fakeAi });
  noAi = buildApp({ db, config });
  await app.listen({ port: 0, host: '127.0.0.1' });
});

after(async () => {
  await app?.close();
  await noAi?.close();
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS ${dbName}`);
});

const call = (server, method, url, { body, token } = {}) =>
  server.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });

let fans = 0;
async function newFan() {
  fans += 1;
  const res = await call(app, 'POST', '/api/auth/signup', { body: { email: `fan${fans}@ai.test`, password: 'secret123', name: `Fan ${fans}` } });
  return res.json().token;
}

test('anyone can ask, with or without a login, but a question is needed', async () => {
  const guest = await app.inject({ method: 'POST', url: '/api/matches/ai1/ask', payload: { question: 'Score?' }, remoteAddress: '10.0.0.1' });
  assert.equal(guest.statusCode, 200);
  assert.equal(typeof guest.json().answer, 'string');
  const token = await newFan();
  assert.equal((await call(app, 'POST', '/api/matches/ai1/ask', { token, body: { question: '   ' } })).statusCode, 400);
  assert.equal((await call(app, 'POST', '/api/matches/ai1/ask', { token, body: { question: 'x'.repeat(201) } })).statusCode, 400);
  assert.equal((await call(app, 'POST', '/api/matches/nope/ask', { token, body: { question: 'Score?' } })).statusCode, 404);
});

test('common questions are answered in code from the live score, the rest by the AI', async () => {
  const token = await newFan();
  const before = questions.length;
  const res = await call(app, 'POST', '/api/matches/ai1/ask', { token, body: { question: 'What is the score?' } });
  assert.equal(res.statusCode, 200);
  const { rows } = await db.query("SELECT sum(runs_bat + extras)::int AS runs FROM balls WHERE match_id = 'ai1' AND innings = 1");
  assert.equal(res.json().source, 'data');
  assert.equal(res.json().grounded, true);
  assert.match(res.json().answer, new RegExp(`^Mumbai Mavericks are ${rows[0].runs}/`));
  assert.equal(questions.length, before); // no AI call

  const open = await call(app, 'POST', '/api/matches/ai1/ask', { token, body: { question: 'Describe the innings so far' } });
  assert.deepEqual(open.json(), { answer: `Mumbai Mavericks have ${rows[0].runs}.`, grounded: true, source: 'ai', lastSeq: 8 });
  // The facts given to the AI are the engine's, built from every ball.
  assert.equal(questions.at(-1).facts.innings[0].runs, rows[0].runs);

  const refused = await call(app, 'POST', '/api/matches/ai1/ask', { token, body: { question: 'What is the weather like?' } });
  assert.deepEqual(refused.json().answer, REFUSAL);
});

test('ask allows 3 questions every 30 seconds', async () => {
  const token = await newFan();
  const codes = [];
  for (let i = 0; i < 4; i += 1) codes.push((await call(app, 'POST', '/api/matches/ai1/ask', { token, body: { question: 'Score?' } })).statusCode);
  assert.deepEqual(codes, [200, 200, 200, 429]);
  // The chat limit is separate.
  assert.equal((await call(app, 'POST', '/api/matches/ai1/chat', { token, body: { text: 'Great over' } })).statusCode, 201);
});

test('guests are limited by address: 6 a minute each, and a forged X-Forwarded-For changes nothing', async () => {
  const ask = (remoteAddress, headers = {}) =>
    app.inject({ method: 'POST', url: '/api/matches/ai1/ask', payload: { question: 'Score?' }, remoteAddress, headers }).then((r) => r.statusCode);
  const codes = [];
  for (let i = 0; i < 7; i += 1) codes.push(await ask('10.0.0.2', { 'x-forwarded-for': `9.9.9.${i}` }));
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429]);
  assert.equal(await ask('10.0.0.3'), 200); // another address has its own allowance
});

test('behind the proxy (TRUST_PROXY=uniquelocal) the address Caddy adds is the one counted', async () => {
  const proxied = buildApp({ db, config: { ...config, trustProxy: 'uniquelocal' }, ai: fakeAi });
  try {
    const ask = (forwarded) =>
      proxied.inject({ method: 'POST', url: '/api/matches/ai1/ask', payload: { question: 'Score?' }, remoteAddress: '172.18.0.5', headers: { 'x-forwarded-for': forwarded } }).then((r) => r.statusCode);
    const codes = [];
    for (let i = 0; i < 7; i += 1) codes.push(await ask('203.0.113.7'));
    assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429]);
    // A fan adding their own header first is still counted by the address Caddy saw.
    assert.equal(await ask('1.2.3.4, 203.0.113.7'), 429);
    assert.equal(await ask('203.0.113.8'), 200);
  } finally {
    await proxied.close();
  }
});

test('with the AI off or out of budget, Ask still answers from the data; a failed call is 503', async () => {
  const token = await newFan();
  const quick = await call(noAi, 'POST', '/api/matches/ai1/ask', { token, body: { question: 'Score?' } });
  assert.equal(quick.statusCode, 200);
  assert.equal(quick.json().source, 'data');
  const other = await call(noAi, 'POST', '/api/matches/ai1/ask', { token, body: { question: 'Describe the innings' } });
  assert.equal(other.statusCode, 200);
  assert.equal(other.json().grounded, false);
  assert.match(other.json().answer, /Without the AI I can answer/);
  const otherFan = await newFan(); // 3 questions per 30 s each
  try {
    aiMode = 'down';
    assert.equal((await call(app, 'POST', '/api/matches/ai1/ask', { token: otherFan, body: { question: 'Describe the innings' } })).statusCode, 503);
    aiMode = 'budget';
    const res = await call(app, 'POST', '/api/matches/ai1/ask', { token: otherFan, body: { question: 'Describe the innings' } });
    assert.equal(res.statusCode, 200);
    assert.match(res.json().answer, /Without the AI I can answer/);
  } finally {
    aiMode = 'ok';
  }
});

test('chat uses the AI check, and only the rules once the budget is used up', async () => {
  const token = await newFan();
  assert.equal((await call(app, 'POST', '/api/matches/ai1/chat', { token, body: { text: 'you rubbish lot' } })).statusCode, 422);
  try {
    aiMode = 'budget';
    assert.equal((await call(app, 'POST', '/api/matches/ai1/chat', { token, body: { text: 'what a catch' } })).statusCode, 201);
    assert.equal((await call(app, 'POST', '/api/matches/ai1/chat', { token, body: { text: 'see www.spam.com' } })).statusCode, 422);
  } finally {
    aiMode = 'ok';
  }
});

test('commentary lines: one per ball, listed by ball and sent live', async () => {
  await saveCommentary(db, { matchId: 'ai1', seq: 1, text: 'First line', source: 'ai' });
  assert.equal(await saveCommentary(db, { matchId: 'ai1', seq: 1, text: 'Again', source: 'plain' }), null);

  const res = await call(app, 'GET', '/api/matches/ai1/commentary');
  assert.deepEqual(res.json().lines, [{ type: 'commentary', seq: 1, text: 'First line', source: 'ai' }]);
  assert.equal((await call(app, 'GET', '/api/matches/nope/commentary')).statusCode, 404);

  const ws = new WebSocket(`ws://127.0.0.1:${app.server.address().port}/ws?matchId=ai1`);
  const got = [];
  ws.on('message', (data) => got.push(JSON.parse(data)));
  await new Promise((resolve) => ws.on('open', resolve));
  while (!got.some((m) => m.type === 'hello')) await new Promise((r) => setTimeout(r, 20));
  await saveCommentary(db, { matchId: 'ai1', seq: 2, text: 'Second line', source: 'plain' });
  app.hub.nudge('ai1');
  const start = Date.now();
  while (!got.some((m) => m.type === 'commentary') && Date.now() - start < 2000) await new Promise((r) => setTimeout(r, 20));
  ws.close();
  assert.deepEqual(got.find((m) => m.type === 'commentary'), { type: 'commentary', seq: 2, text: 'Second line', source: 'plain' });
});

test('summaries are listed for the match being played now', async () => {
  const res = await call(app, 'GET', '/api/matches/ai1/summaries');
  assert.deepEqual(res.json(), { cycle: 1, summaries: [] });
  await db.query(
    `INSERT INTO innings_summaries (match_id, cycle, innings, text, highlights, source)
     VALUES ('ai1', 1, 1, 'Plain summary', '[{"kind":"bat","title":"Top score","text":"X 50"}]', 'plain'),
            ('ai1', 0, 1, 'An older run', '[]', 'plain')`,
  );
  const after = await call(app, 'GET', '/api/matches/ai1/summaries');
  assert.deepEqual(after.json().summaries, [{ innings: 1, text: 'Plain summary', highlights: [{ kind: 'bat', title: 'Top score', text: 'X 50' }], source: 'plain' }]);
  assert.equal((await call(app, 'GET', '/api/matches/nope/summaries')).statusCode, 404);
});
