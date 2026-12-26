import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createPool, getPushSubscriptions, savePushSubscription } from '@krikbuzz/store';
import pg from 'pg';
import { migrate } from '../../server/src/migrate.js';
import { createPusher } from '../src/pusher.js';

// Wicket alerts go to every subscribed browser, only for wickets, and dead browsers are forgotten.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@127.0.0.1:55432/postgres';
const dbName = `krikbuzz_pusher_${process.pid}`;
let db;
let userId;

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
  await db.query("INSERT INTO matches (id, team_a, team_b) VALUES ('w1', 'Mumbai Mavericks', 'Chennai Chargers')");
  ({ rows: [{ id: userId }] } = await db.query("INSERT INTO users (email, name, password_hash) VALUES ('a@push.test', 'A', 'x') RETURNING id"));
  for (const n of [1, 2, 3]) {
    await savePushSubscription(db, { matchId: 'w1', userId, endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'k', auth: 'a' } });
  }
});

after(async () => {
  await db?.end();
  await onServer(`DROP DATABASE IF EXISTS ${dbName}`);
});

const ball = { innings: 1, over: 3, bowler: 'Harish Babu', striker: 'Kabir Nair', playerOut: 'Kabir Nair', wicketType: 'bowled', runsBat: 0, extras: 0 };
const score = { innings: [{ battingTeam: 'Mumbai Mavericks', runs: 21, wickets: 2, legalBalls: 15 }] };

test('a wicket goes to every browser, with the score; other balls send nothing', async () => {
  const sent = [];
  const pusher = createPusher({ db, matchId: 'w1', send: async (sub, payload, options) => sent.push({ sub, payload: JSON.parse(payload), options }) });
  pusher.ball({ ...ball, wicketType: null, playerOut: null, runsBat: 4 }, score);
  assert.equal(pusher.busy(), false);
  pusher.ball(ball, score);
  assert.equal(pusher.busy(), true); // returns at once: the bowling loop never waits
  while (pusher.busy()) await sleep(10);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0].payload, {
    title: 'Wicket! Mumbai Mavericks 21/2',
    body: 'Babu to Nair, Nair is out, bowled, after 2.3 overs.',
    tag: 'wicket-w1',
    url: '/',
  });
  assert.deepEqual(sent[0].options, { TTL: 60, urgency: 'high' });
});

test('a browser that has gone (410) is forgotten; other failures are kept', async () => {
  const pusher = createPusher({
    db, matchId: 'w1', log: { warn() {}, error() {} },
    send: async (sub) => {
      if (sub.endpoint.endsWith('/1')) throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (sub.endpoint.endsWith('/2')) throw Object.assign(new Error('busy'), { statusCode: 503 });
    },
  });
  pusher.ball(ball, score);
  while (pusher.busy()) await sleep(10);
  const left = (await getPushSubscriptions(db, 'w1')).map((s) => s.endpoint.at(-1)).sort();
  assert.deepEqual(left, ['2', '3']);
});
