import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall, createMatch, finishedInnings, inningsHighlights, nextBall, plainSummary } from '../src/index.js';

function playUntil(done) {
  let match = createMatch({ teamA: 'Mumbai Mavericks', teamB: 'Chennai Chargers', cycle: 1 });
  while (!done(match)) match = applyBall(match, nextBall(match));
  return match;
}

test('an innings counts as finished once the next starts or the match ends', () => {
  assert.equal(finishedInnings(playUntil((m) => m.innings[0].legalBalls === 30)).length, 0);
  assert.equal(finishedInnings(playUntil((m) => m.innings.length === 2)).length, 1);
  assert.equal(finishedInnings(playUntil((m) => m.result !== null)).length, 2);
});

test('highlights and the plain summary match the scorecard, over many matches', () => {
  for (let i = 0; i < 100; i += 1) {
    const match = playUntil((m) => m.result !== null);
    for (const index of [0, 1]) {
      const innings = match.innings[index];
      const [bat, bowl, over] = inningsHighlights(match, index);
      const most = Math.max(...Object.values(innings.batters).map((b) => b.runs));
      assert.match(bat.text, new RegExp(` ${most}\\*? off `));
      const wickets = Math.max(...Object.values(innings.bowlers).map((b) => b.wickets));
      assert.match(bowl.text, new RegExp(` ${wickets}/\\d+ in `));
      const biggest = Math.max(...innings.overs.map((o) => o.runs));
      assert.match(over.text, new RegExp(`went for ${biggest} run`));
      const score = innings.wickets === 10 ? `${innings.runs} all out` : `${innings.runs} for ${innings.wickets}`;
      assert.ok(plainSummary(match, index).startsWith(`${innings.battingTeam} made ${score} in `));
    }
    assert.ok(plainSummary(match, 1).endsWith(match.result));
    assert.match(plainSummary(match, 0), new RegExp(`need ${match.target} to win`));
  }
});
