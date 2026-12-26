import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall, ballSymbol, createMatch, nextBall, oversText, replay, runRate, squads } from '../src/index.js';

const newMatch = () => createMatch({ teamA: 'Mumbai Mavericks', teamB: 'Chennai Chargers', cycle: 1 });
const [desai, nair, kulkarni] = squads['Mumbai Mavericks'];
const bowler = squads['Chennai Chargers'].at(-1);

// Bowls a ball at the current batters. Only the interesting parts need giving.
function bowl(match, details = {}) {
  const { striker, nonStriker } = match.innings.at(-1);
  return applyBall(match, {
    cycle: match.cycle, striker, nonStriker, bowler,
    runsBat: 0, extras: 0, extraType: null, wicketType: null, playerOut: null, ...details,
  });
}
const bowlMany = (match, count, details) => Array.from({ length: count }).reduce((m) => bowl(m, details), match);
const wide = { extras: 1, extraType: 'wide' };

// A small repeatable random number generator (mulberry32).
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('a single adds a run and changes the strike', () => {
  const innings = bowl(newMatch(), { runsBat: 1 }).innings[0];
  assert.equal(innings.runs, 1);
  assert.equal(innings.striker, nair);
  assert.deepEqual(innings.batters[desai], { runs: 1, balls: 1, fours: 0, sixes: 0, out: null });
});

test('applying a ball does not change the match passed in', () => {
  const before = newMatch();
  bowl(before, { runsBat: 4 });
  assert.deepEqual(before, newMatch());
});

test('wides and no-balls add runs but are not legal balls', () => {
  let innings = bowl(newMatch(), wide).innings[0];
  assert.equal(innings.runs, 1);
  assert.equal(innings.legalBalls, 0);
  assert.equal(innings.batters[desai].balls, 0);
  assert.equal(innings.bowlers[bowler].runs, 1);
  assert.equal(innings.striker, desai);

  innings = bowl(newMatch(), { extras: 1, extraType: 'noball', runsBat: 4 }).innings[0];
  assert.equal(innings.runs, 5);
  assert.equal(innings.legalBalls, 0);
  assert.equal(innings.batters[desai].runs, 4);
  assert.equal(innings.batters[desai].balls, 1);
  assert.equal(innings.bowlers[bowler].runs, 5);
});

test('byes and leg byes go to the team, not the batter or bowler', () => {
  for (const extraType of ['bye', 'legbye']) {
    const innings = bowl(newMatch(), { extras: 1, extraType }).innings[0];
    assert.equal(innings.runs, 1);
    assert.equal(innings.legalBalls, 1);
    assert.equal(innings.batters[desai].runs, 0);
    assert.equal(innings.bowlers[bowler].runs, 0);
    assert.equal(innings.striker, nair);
  }
});

test('the bowler gets a wicket for a catch but not a run-out', () => {
  const caught = bowl(newMatch(), { wicketType: 'caught', playerOut: desai }).innings[0];
  assert.equal(caught.bowlers[bowler].wickets, 1);
  assert.equal(caught.striker, kulkarni);

  const runout = bowl(newMatch(), { wicketType: 'runout', playerOut: nair }).innings[0];
  assert.equal(runout.bowlers[bowler].wickets, 0);
  assert.equal(runout.wickets, 1);
  assert.equal(runout.striker, desai);
  assert.equal(runout.nonStriker, kulkarni);
});

test('the strike changes at the end of an over, after six legal balls', () => {
  let match = bowlMany(bowl(newMatch(), wide), 5);
  assert.equal(match.innings[0].bowler, bowler);
  match = bowl(match);
  assert.equal(match.innings[0].bowler, null);
  assert.equal(match.innings[0].striker, nair);
  assert.equal(match.innings[0].thisOver.length, 7);
  assert.equal(bowl(match).innings[0].thisOver.length, 1);
});

test('a single off the last ball keeps the same batter on strike', () => {
  assert.equal(bowl(bowlMany(newMatch(), 5), { runsBat: 1 }).innings[0].striker, desai);
});

test('an innings ends after 20 overs or 10 wickets', () => {
  const overs = bowlMany(newMatch(), 120, { runsBat: 2 });
  assert.equal(overs.innings.length, 2);
  assert.equal(overs.target, 241);

  let match = newMatch();
  for (let i = 0; i < 10; i += 1) match = bowl(match, { wicketType: 'bowled', playerOut: match.innings[0].striker });
  assert.equal(match.innings[0].wickets, 10);
  assert.equal(match.innings.length, 2);
});

test('all three results are reported', () => {
  const chase = bowlMany(newMatch(), 120, { runsBat: 2 }); // target 241
  assert.equal(bowlMany(chase, 41, { runsBat: 6 }).result, 'Chennai Chargers won by 10 wickets');
  assert.equal(bowlMany(chase, 120, { runsBat: 2 }).result, 'Match tied');
  assert.equal(bowl(bowlMany(chase, 119, { runsBat: 2 })).result, 'Mumbai Mavericks won by 2 runs');
});

test('a ball from the next cycle starts a new match with the other team batting', () => {
  const next = bowl(bowl(newMatch(), { runsBat: 6 }), {
    cycle: 2, striker: squads['Chennai Chargers'][0], bowler: squads['Mumbai Mavericks'].at(-1), runsBat: 1,
  });
  assert.equal(next.innings[0].battingTeam, 'Chennai Chargers');
  assert.equal(next.innings[0].runs, 1);
});

test('the chart, partnership and last wicket are kept up to date', () => {
  let match = bowl(newMatch(), { runsBat: 4 });
  match = bowl(match, wide);
  match = bowlMany(match, 4);
  match = bowl(match, { wicketType: 'bowled', playerOut: match.innings[0].striker });
  match = bowl(match, { runsBat: 6 });
  const innings = match.innings[0];
  assert.deepEqual(innings.overs, [{ runs: 5, wickets: 1 }, { runs: 6, wickets: 0 }]);
  assert.deepEqual(innings.partnership, { runs: 6, balls: 1 });
  assert.equal(innings.lastWicket.how, 'bowled');
  assert.equal(innings.lastWicket.bowler, bowler);
});

test('overs, run rate and symbols', () => {
  assert.equal(oversText(99), '16.3');
  assert.equal(runRate(0, 0), 0);
  assert.equal(runRate(142, 99).toFixed(2), '8.61');
  assert.equal(ballSymbol({ runsBat: 4, extras: 0 }), '4');
  assert.equal(ballSymbol({ runsBat: 0, extras: 1, extraType: 'wide' }), '1wd');
  assert.equal(ballSymbol({ runsBat: 0, extras: 0, wicketType: 'bowled' }), 'W');
});

test('200 simulated matches obey the rules and replay to the same score', () => {
  const totals = [];
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = seeded(seed);
    const balls = [];
    let match = newMatch();
    while (!match.result) {
      const ball = nextBall(match, random);
      const previous = balls.at(-1);
      const newOver = previous && (previous.over !== ball.over || previous.innings !== ball.innings);
      if (previous && !newOver) assert.equal(ball.bowler, previous.bowler);
      if (newOver && previous.innings === ball.innings) assert.notEqual(ball.bowler, previous.bowler);
      balls.push(ball);
      match = applyBall(match, ball);
    }
    assert.deepEqual(replay(newMatch(), balls), match);

    for (const innings of match.innings) {
      const sum = (items, key) => Object.values(items).reduce((total, item) => total + item[key], 0);
      assert.equal(sum(innings.batters, 'runs') + innings.extras, innings.runs);
      assert.equal(sum(innings.bowlers, 'balls'), innings.legalBalls);
      assert.equal(Object.values(innings.batters).filter((b) => b.out).length, innings.wickets);
      assert.ok(innings.legalBalls <= 120 && innings.wickets <= 10);
      for (const figures of Object.values(innings.bowlers)) assert.ok(figures.balls <= 24);
      assert.equal(innings.overs.reduce((total, over) => total + over.runs, 0), innings.runs);
      assert.equal(innings.overs.reduce((total, over) => total + over.wickets, 0), innings.wickets);
    }
    totals.push(match.innings[0].runs);
  }
  const average = totals.reduce((a, b) => a + b) / totals.length;
  assert.ok(average > 140 && average < 180, `average first innings was ${average}`);
});

test('a seeded ball depends only on its place, so the loop replays the same matches', async () => {
  const { applyBall: apply, createMatch: create, nextSeededBall: seeded } = await import('../src/index.js');
  const play = (cycle, count, seed) => {
    let score = create({ teamA: 'Mumbai Mavericks', teamB: 'Chennai Chargers', cycle });
    const balls = [];
    for (let i = 0; i < count; i += 1) {
      const ball = seeded(score, { seed, library: 4 });
      balls.push(ball);
      score = apply(score, ball);
    }
    return balls;
  };
  const strip = (balls) => balls.map(({ cycle, ...rest }) => rest);
  // Cycles 2 and 6 are the same library match (6 % 4 === 2): same balls, same slots.
  assert.deepEqual(strip(play(2, 300, 'secret')), strip(play(6, 300, 'secret')));
  assert.throws(() => seeded(create({ teamA: 'Mumbai Mavericks', teamB: 'Chennai Chargers', cycle: 1 }), { seed: 'x', library: 5 }));
  // Another seed gives another match.
  assert.notDeepEqual(strip(play(2, 60, 'secret')), strip(play(2, 60, 'other')));
  // Slots name each ball's place, and match number one.
  assert.equal(play(2, 1, 'secret')[0].slot, '2:1:1');
  assert.ok(play(3, 300, 'secret').some((ball) => ball.slot.startsWith('3:2:')), 'reaches the second innings');
});
