import { squads } from './squads.js';

// The cricket rules. Everything here is a pure function: no database, clock or network.
// The server, the worker and the browser all use it, so they always agree on the score.

const BALLS_PER_OVER = 6;
const MAX_BALLS = 20 * BALLS_PER_OVER;
const MAX_WICKETS = 10;

function createInnings(battingTeam, bowlingTeam) {
  const [striker, nonStriker] = squads[battingTeam];
  return {
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    deliveries: 0, // every ball bowled, wides and no-balls too: a ball's place in the innings
    extras: 0,
    striker,
    nonStriker,
    bowler: null, // null between overs, until the next ball names one
    lastBowler: null,
    batters: { [striker]: newBatter(), [nonStriker]: newBatter() },
    bowlers: {},
    thisOver: [],
    overs: [], // runs and wickets in each over, for the chart
    partnership: { runs: 0, balls: 0 },
    lastWicket: null,
  };
}

const newBatter = () => ({ runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
const newBowler = () => ({ runs: 0, balls: 0, wickets: 0 });

export function createMatch({ teamA, teamB, cycle }) {
  // The teams take turns to bat first.
  const [first, second] = cycle % 2 === 1 ? [teamA, teamB] : [teamB, teamA];
  return { teamA, teamB, cycle, target: null, result: null, innings: [createInnings(first, second)] };
}

export const runsFromBall = (ball) => ball.runsBat + ball.extras;

// Returns the match after one more ball. The match passed in is not changed.
export function applyBall(match, ball) {
  // The demo loops: the first ball of a new cycle starts a fresh match.
  const next = ball.cycle === match.cycle ? structuredClone(match) : createMatch({ ...match, cycle: ball.cycle });
  const innings = next.innings.at(-1);

  innings.deliveries = (innings.deliveries ?? 0) + 1;
  if (innings.bowler === null) innings.thisOver = [];
  innings.bowler = ball.bowler;
  innings.bowlers[ball.bowler] ??= newBowler();
  innings.thisOver.push(ballSymbol(ball));
  // Index of the over this ball belongs to. A wide in over 1 still belongs to over 1.
  const overIndex = Math.floor(innings.legalBalls / BALLS_PER_OVER);
  innings.overs[overIndex] ??= { runs: 0, wickets: 0 };

  const batter = innings.batters[ball.striker];
  const bowler = innings.bowlers[ball.bowler];
  const isWide = ball.extraType === 'wide';
  const isNoBall = ball.extraType === 'noball';
  const isLegal = !isWide && !isNoBall;

  innings.runs += runsFromBall(ball);
  innings.overs[overIndex].runs += runsFromBall(ball);
  innings.partnership.runs += runsFromBall(ball);
  innings.extras += ball.extras;
  batter.runs += ball.runsBat;
  if (!isWide) batter.balls += 1; // a no-ball counts as faced, a wide does not
  if (ball.runsBat === 4) batter.fours += 1;
  if (ball.runsBat === 6) batter.sixes += 1;
  // Byes and leg byes are not the bowler's fault.
  bowler.runs += ball.runsBat + (isLegal ? 0 : ball.extras);
  if (isLegal) {
    innings.partnership.balls += 1;
    innings.legalBalls += 1;
    bowler.balls += 1;
  }

  if (ball.wicketType) {
    innings.wickets += 1;
    innings.batters[ball.playerOut].out = ball.wicketType;
    innings.overs[overIndex].wickets += 1;
    const out = innings.batters[ball.playerOut];
    innings.lastWicket = { name: ball.playerOut, runs: out.runs, balls: out.balls, how: ball.wicketType, bowler: ball.bowler };
    innings.partnership = { runs: 0, balls: 0 };
    if (ball.wicketType !== 'runout') bowler.wickets += 1;
    bringInNextBatter(innings, ball.playerOut);
  }

  // One run of a wide or no-ball is a penalty: nobody ran it.
  const runsRun = runsFromBall(ball) - (isLegal ? 0 : 1);
  if (runsRun % 2 === 1) swapStrike(innings);

  if (isLegal && innings.legalBalls % BALLS_PER_OVER === 0) {
    swapStrike(innings);
    innings.lastBowler = innings.bowler;
    innings.bowler = null;
  }

  finishInningsIfOver(next, innings);
  return next;
}

export const replay = (match, balls) => balls.reduce(applyBall, match);

function swapStrike(innings) {
  [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
}

function bringInNextBatter(innings, playerOut) {
  // Two batters open, so after one wicket the next is number 3, which is index 2.
  const nextBatter = squads[innings.battingTeam][innings.wickets + 1];
  if (!nextBatter) return; // all out
  innings.batters[nextBatter] = newBatter();
  if (innings.striker === playerOut) innings.striker = nextBatter;
  else innings.nonStriker = nextBatter;
}

function finishInningsIfOver(match, innings) {
  const chased = match.target !== null && innings.runs >= match.target;
  const done = chased || innings.wickets === MAX_WICKETS || innings.legalBalls === MAX_BALLS;
  if (!done) return;

  if (match.innings.length === 1) {
    match.target = innings.runs + 1;
    match.innings.push(createInnings(innings.bowlingTeam, innings.battingTeam));
    return;
  }
  const defended = match.target - 1 - innings.runs;
  if (chased) {
    const left = MAX_WICKETS - innings.wickets;
    match.result = `${innings.battingTeam} won by ${left} ${left === 1 ? 'wicket' : 'wickets'}`;
  } else if (defended === 0) {
    match.result = 'Match tied';
  } else {
    match.result = `${innings.bowlingTeam} won by ${defended} ${defended === 1 ? 'run' : 'runs'}`;
  }
}

// 99 legal balls is "16.3": 16 full overs and 3 balls.
export const oversText = (balls) => `${Math.floor(balls / BALLS_PER_OVER)}.${balls % BALLS_PER_OVER}`;

export const runRate = (runs, balls) => (balls === 0 ? 0 : (runs / balls) * BALLS_PER_OVER);

// The short form shown in the circles: 4, 6, W, 1wd, 2lb.
export function ballSymbol(ball) {
  if (ball.wicketType) return 'W';
  const suffix = { wide: 'wd', noball: 'nb', bye: 'b', legbye: 'lb' }[ball.extraType] ?? '';
  return `${runsFromBall(ball)}${suffix}`;
}
