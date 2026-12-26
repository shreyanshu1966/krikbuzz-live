import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { bowlBall, createPool } from '@krikbuzz/store';
import pg from 'pg';
import { migrate } from '../../server/src/migrate.js';
import { createCommentator } from '../src/commentator.js';

// Every ball gets exactly one line, whatever the AI does. Makes and drops its own database.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const dbName = `krikbuzz_commentary_${process.pid}`;
let db;
const quiet = { warn() {}, error() {} };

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
});

after(async () => {
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS ${dbName}`);
});

let matches = 0;
async function matchWithBalls(count, sim = null) {
  matches += 1;
  const id = `c${matches}`;
  await db.query("INSERT INTO matches (id, team_a, team_b) VALUES ($1, 'Mumbai Mavericks', 'Chennai Chargers')", [id]);
  for (let i = 0; i < count; i += 1) await bowlBall(db, id, sim);
  return id;
}

// Ticks until every ball has a line and nothing is being written.
async function runUntilDone(commentator, matchId, balls) {
  for (let i = 0; i < 200; i += 1) {
    await commentator.tick();
    const { rows } = await db.query('SELECT count(*)::int AS n FROM commentary WHERE match_id = $1', [matchId]);
    if (rows[0].n === balls && !commentator.busy()) return;
    await sleep(20);
  }
  throw new Error('Commentary did not finish');
}

const lines = async (matchId) =>
  (await db.query('SELECT seq, text, source FROM commentary WHERE match_id = $1 ORDER BY seq', [matchId])).rows;

test('without AI every ball gets the plain line', async () => {
  const matchId = await matchWithBalls(6);
  const published = [];
  const commentator = createCommentator({ db, ai: null, notifier: { publish: async (id, seq) => published.push(seq) }, matchId, log: quiet });
  await runUntilDone(commentator, matchId, 6);
  const saved = await lines(matchId);
  assert.deepEqual(saved.map((line) => line.seq), [1, 2, 3, 4, 5, 6]);
  assert.ok(saved.every((line) => line.source === 'plain' && / to /.test(line.text)));
  assert.equal(published.length, 6);
});

test('AI lines, with the plain line where the AI fails', async () => {
  const matchId = await matchWithBalls(6);
  const ai = {
    async commentary(ball) {
      if (ball.seq === 3) throw new Error('made up a number');
      return `AI line for ${ball.seq}, ${ball.bowler} to ${ball.striker}`;
    },
  };
  const commentator = createCommentator({ db, ai, notifier: null, matchId, log: quiet });
  await runUntilDone(commentator, matchId, 6);
  const saved = await lines(matchId);
  assert.deepEqual(saved.map((line) => line.source), ['ai', 'ai', 'plain', 'ai', 'ai', 'ai']);
});

test('a slow AI never holds more than three balls, and old balls go plain', async () => {
  const matchId = await matchWithBalls(8);
  let atOnce = 0;
  let most = 0;
  const ai = {
    async commentary(ball) {
      atOnce += 1;
      most = Math.max(most, atOnce);
      await sleep(150);
      atOnce -= 1;
      return `Slow line ${ball.seq}`;
    },
  };
  // Balls count as fresh for 200ms only, so the ones waiting for a slot end up plain.
  const commentator = createCommentator({ db, ai, notifier: null, matchId, log: quiet, freshForMs: 200 });
  await db.query("UPDATE balls SET created_at = now() WHERE match_id = $1", [matchId]);
  await runUntilDone(commentator, matchId, 8);
  const saved = await lines(matchId);
  assert.equal(saved.length, 8);
  assert.ok(most <= 3, `at most 3 AI calls at once, saw ${most}`);
  assert.ok(saved.some((line) => line.source === 'plain'));
  assert.ok(saved.some((line) => line.source === 'ai'));
});

test('a seeded ball takes its line from the bank, unless the bank line was for another ball', async () => {
  const { ballFingerprint } = await import('@krikbuzz/engine');
  const { saveBankLines } = await import('@krikbuzz/store');
  const matchId = await matchWithBalls(4, { seed: `test-${process.pid}`, library: 4 });
  const { rows } = await db.query('SELECT * FROM balls WHERE match_id = $1 ORDER BY seq', [matchId]);
  const toBall = (row) => ({ innings: row.innings, over: row.over, ballInOver: row.ball_in_over, striker: row.striker,
    nonStriker: row.non_striker, bowler: row.bowler, runsBat: row.runs_bat, extras: row.extras, extraType: row.extra_type,
    wicketType: row.wicket_type, playerOut: row.player_out });
  assert.ok(rows.every((row) => /^\d+:1:\d+$/.test(row.slot)), 'seeded balls have slots');
  await saveBankLines(db, [
    { slot: rows[0].slot, fingerprint: ballFingerprint(toBall(rows[0])), text: 'Bank line one', model: 'test' },
    { slot: rows[1].slot, fingerprint: 'another ball', text: 'Wrong ball', model: 'test' },
  ]);
  let liveCalls = 0;
  const ai = { async commentary(ball) { liveCalls += 1; return `Live line ${ball.seq}`; } };
  const commentator = createCommentator({ db, ai, notifier: null, matchId, log: quiet });
  await runUntilDone(commentator, matchId, 4);
  const saved = await lines(matchId);
  assert.deepEqual(saved.map((line) => line.text), ['Bank line one', 'Live line 2', 'Live line 3', 'Live line 4']);
  assert.ok(saved.every((line) => line.source === 'ai'));
  assert.equal(liveCalls, 3); // the bank line cost no call
});

// Bowls until the first innings is over.
async function finishFirstInnings(matchId) {
  for (;;) {
    const { rows } = await db.query('SELECT max(innings) AS innings FROM balls WHERE match_id = $1', [matchId]);
    if (rows[0].innings === 2) return;
    await bowlBall(db, matchId);
  }
}

test('each finished innings gets one summary with three highlights', async () => {
  const { createSummarizer } = await import('../src/summarizer.js');
  const matchId = await matchWithBalls(0);
  const published = [];
  const notifier = { publish: async () => published.push(1) };
  const plain = createSummarizer({ db, ai: null, notifier, matchId, log: quiet });
  await plain.tick();
  assert.equal((await db.query('SELECT 1 FROM innings_summaries WHERE match_id = $1', [matchId])).rowCount, 0);

  await finishFirstInnings(matchId);
  await plain.tick();
  await plain.tick(); // a second look must not write it again
  const { rows } = await db.query('SELECT * FROM innings_summaries WHERE match_id = $1', [matchId]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].innings, 1);
  assert.equal(rows[0].source, 'plain');
  assert.deepEqual(rows[0].highlights.map((item) => item.kind), ['bat', 'bowl', 'over']);
  assert.match(rows[0].text, /need \d+ to win/);
  assert.equal(published.length, 1);
});

test('the AI summary is used when it works, the plain one when it fails', async () => {
  const { createSummarizer } = await import('../src/summarizer.js');
  for (const [ai, source] of [
    [{ summary: async (facts, number) => `A fine innings ${number}.` }, 'ai'],
    [{ summary: async () => { throw new Error('made up a number'); } }, 'plain'],
  ]) {
    const matchId = await matchWithBalls(0);
    await finishFirstInnings(matchId);
    await createSummarizer({ db, ai, notifier: null, matchId, log: quiet }).tick();
    const { rows } = await db.query('SELECT source, text FROM innings_summaries WHERE match_id = $1', [matchId]);
    assert.equal(rows[0].source, source);
  }
});
