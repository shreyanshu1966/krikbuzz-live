import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall, bucketFor, createMatch, finishedOver, nextBall, nextOpenOver, pointsFor, predictionClosed } from '../src/index.js';

const newMatch = () => createMatch({ teamA: 'Mumbai Mavericks', teamB: 'Chennai Chargers', cycle: 1 });

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('runs fall into the agreed buckets', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 36].map(bucketFor), ['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
});

test('10 points for the right bucket, 3 for the one next to it, 0 otherwise', () => {
  assert.equal(pointsFor('6-10', '6-10'), 10);
  assert.equal(pointsFor('0-5', '6-10'), 3);
  assert.equal(pointsFor('11+', '6-10'), 3);
  assert.equal(pointsFor('0-5', '11+'), 0);
  assert.equal(pointsFor('11+', '0-5'), 0);
});

test('an over locks when its first ball is bowled, even if that ball is a wide', () => {
  let match = newMatch();
  assert.equal(predictionClosed(match, 1, 1), null);
  const random = seeded(7);
  // Bowl one wide by hand to start over 1.
  const first = nextBall(match, random);
  match = applyBall(match, { ...first, runsBat: 0, extras: 1, extraType: 'wide', wicketType: null, playerOut: null });
  assert.match(predictionClosed(match, 1, 1), /started/);
  assert.equal(predictionClosed(match, 1, 2), null);
  assert.equal(predictionClosed(match, 2, 1), null, 'the second innings is open while the first is on');
});

test('between overs the next over is still open', () => {
  let match = newMatch();
  const random = seeded(3);
  while (match.innings[0].legalBalls < 6) match = applyBall(match, nextBall(match, random));
  assert.equal(match.innings[0].bowler, null);
  assert.match(predictionClosed(match, 1, 1), /started/);
  assert.equal(predictionClosed(match, 1, 2), null);
});

test('in 200 simulated matches every over is settled once, with the runs the scorecard shows', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = seeded(seed);
    let match = newMatch();
    const settled = new Map(); // "innings-over" -> runs
    while (!match.result) {
      const ball = nextBall(match, random);
      // Just before a ball, its over is open only if it is the first ball of that over.
      const open = predictionClosed(match, ball.innings, ball.over) === null;
      assert.equal(open, match.innings.at(-1).bowler === null, `seed ${seed}`);
      // The over the app offers is always one the server accepts.
      // Only in the last over of the chase is there nothing left to offer.
      const offered = nextOpenOver(match);
      if (offered) assert.equal(predictionClosed(match, offered.innings, offered.over), null);
      else assert.ok(match.innings.length === 2 && match.innings[1].legalBalls >= 114);
      match = applyBall(match, ball);
      const runs = finishedOver(match, ball);
      if (runs === null) continue;
      const key = `${ball.innings}-${ball.over}`;
      assert.ok(!settled.has(key), `over ${key} settled twice (seed ${seed})`);
      settled.set(key, runs);
    }
    for (const [index, innings] of match.innings.entries()) {
      innings.overs.forEach((over, i) => assert.equal(settled.get(`${index + 1}-${i + 1}`), over.runs, `seed ${seed}`));
      const total = innings.overs.reduce((sum, over) => sum + over.runs, 0);
      assert.equal(total, innings.runs);
    }
  }
});
