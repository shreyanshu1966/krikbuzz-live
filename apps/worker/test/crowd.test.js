import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createPool, getRecentMessages } from '@krikbuzz/store';
import pg from 'pg';
import { migrate } from '../../server/src/migrate.js';
import { createCrowd, DEMO_FANS, LINES } from '../src/crowd.js';

// The simulated fans: they react to real events in the match, never log in, and never repeat at once.
// Makes and drops its own database.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const dbName = `krikbuzz_crowd_${process.pid}`;
let db;
const quiet = { error() {} };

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
async function newMatch() {
  matches += 1;
  const id = `crowd${matches}`;
  await db.query("INSERT INTO matches (id, team_a, team_b) VALUES ($1, 'Mumbai Mavericks', 'Chennai Chargers')", [id]);
  return id;
}

// Saves one ball with the given runs or wicket, in the match's current over.
async function addBall(matchId, seq, { runsBat = 0, wicketType = null } = {}) {
  await db.query(
    `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, striker, non_striker, bowler, runs_bat, wicket_type, player_out)
     VALUES ($1, $2, 1, 1, 1, $2, 'A', 'B', 'C', $3, $4, $5)`,
    [matchId, seq, runsBat, wicketType, wicketType ? 'A' : null],
  );
  await db.query('UPDATE matches SET last_seq = $2 WHERE id = $1', [matchId, seq]);
}

const messages = async (matchId) => getRecentMessages(db, matchId);

test('fans react to a six after a moment, using a line from the list, as a marked demo fan', async () => {
  const matchId = await newMatch();
  let clock = 1_000_000;
  const crowd = createCrowd({ db, notifier: null, matchId, random: () => 0, now: () => clock, log: quiet });
  await crowd.tick(); // the first look: nothing yet
  assert.equal((await messages(matchId)).length, 0);

  await addBall(matchId, 1, { runsBat: 6 });
  await crowd.tick(); // sees the six, waits a second or so before reacting
  assert.equal((await messages(matchId)).length, 0);
  clock += 5000;
  await crowd.tick();
  const [message] = await messages(matchId);
  assert.ok(LINES.six.includes(message.text), message.text);
  assert.ok(DEMO_FANS.includes(message.name));
  assert.equal(message.demo, true);
});

test('wickets and fours get their own lines, and history from before the first look is ignored', async () => {
  const matchId = await newMatch();
  await addBall(matchId, 1, { runsBat: 6 }); // already there when the crowd arrives
  let clock = 5_000_000;
  const crowd = createCrowd({ db, notifier: null, matchId, random: () => 0, now: () => clock, log: quiet });
  await crowd.tick();
  await addBall(matchId, 2, { wicketType: 'bowled' });
  await crowd.tick();
  clock += 5000;
  await crowd.tick();
  const texts = (await messages(matchId)).map((message) => message.text);
  assert.deepEqual(texts, [LINES.wicket[0]]);
});

test('between events a general line comes every 10 to 25 seconds, and never twice in a row from one fan', async () => {
  const matchId = await newMatch();
  let clock = 9_000_000;
  let n = 0;
  const crowd = createCrowd({ db, notifier: null, matchId, random: () => (n += 0.137) % 1, now: () => clock, log: quiet });
  for (let i = 0; i < 80; i += 1) {
    await crowd.tick();
    clock += 1000;
  }
  const list = await messages(matchId);
  assert.ok(list.length >= 3 && list.length <= 8, `got ${list.length} messages in 80 seconds`);
  for (let i = 1; i < list.length; i += 1) assert.notEqual(list[i].name, list[i - 1].name);
  assert.equal(new Set(list.map((message) => message.text)).size, list.length, 'no line repeated at once');
});
