import { describeBall, howOut, oversText, runRate } from '@krikbuzz/engine';

// Turns the live score into the only facts the AI is allowed to use.
// Everything here is worked out by the engine from saved balls, so it is always right.
// Numbers are rounded here, once, so the AI copies them instead of doing sums itself.

const round = (value, places = 2) => Number(value.toFixed(places));

// Runs per 100 balls.
const strikeRate = (runs, balls) => (balls === 0 ? 0 : round((runs / balls) * 100, 1));

// finished: the innings is over, so the two batters left are "not out", not batting.
function battingFacts(innings, finished) {
  const status = (name, batter) => {
    if (batter.out) return `out, ${howOut(batter.out)}`;
    if (finished) return 'not out';
    return name === innings.striker ? 'batting, on strike' : name === innings.nonStriker ? 'batting' : 'not out';
  };
  return Object.entries(innings.batters).map(([name, batter]) => ({
    name,
    runs: batter.runs,
    balls: batter.balls,
    fours: batter.fours,
    sixes: batter.sixes,
    strikeRate: strikeRate(batter.runs, batter.balls),
    status: status(name, batter),
  }));
}

function bowlingFacts(innings) {
  return Object.entries(innings.bowlers).map(([name, bowler]) => ({
    name,
    overs: oversText(bowler.balls),
    runs: bowler.runs,
    wickets: bowler.wickets,
    economy: round(runRate(bowler.runs, bowler.balls)),
  }));
}

function inningsFacts(innings, number, finished) {
  return {
    innings: number,
    battingTeam: innings.battingTeam,
    bowlingTeam: innings.bowlingTeam,
    runs: innings.runs,
    wickets: innings.wickets,
    overs: oversText(innings.legalBalls),
    extras: innings.extras,
    runRate: round(runRate(innings.runs, innings.legalBalls)),
    batting: battingFacts(innings, finished),
    bowling: bowlingFacts(innings),
    runsInEachOver: innings.overs.map((over, index) => ({ over: index + 1, runs: over.runs, wickets: over.wickets })),
    partnership: innings.partnership,
    lastWicket: innings.lastWicket,
  };
}

// score: the engine's match object. recentBalls: the latest balls, oldest first.
export function buildFacts(score, recentBalls = []) {
  const current = score.innings.at(-1);
  const facts = {
    format: 'Twenty20: 20 overs per side, 6 balls per over',
    teams: [score.teamA, score.teamB],
    result: score.result,
    innings: score.innings.map((innings, index) => inningsFacts(innings, index + 1, index < score.innings.length - 1 || Boolean(score.result))),
    now: {
      innings: score.innings.length,
      over: Math.min(20, Math.floor(current.legalBalls / 6) + 1),
      striker: current.striker,
      nonStriker: current.nonStriker,
      bowler: current.bowler ?? 'between overs',
      thisOver: current.thisOver,
    },
    lastBalls: recentBalls.slice(-12).map((ball) => ({
      innings: ball.innings,
      ball: `${ball.over - 1}.${ball.ballInOver}`,
      what: describeBall(ball),
    })),
  };

  if (score.target !== null && !score.result) {
    const ballsLeft = 120 - current.legalBalls;
    const need = score.target - current.runs;
    facts.chase = {
      target: score.target,
      runsNeeded: need,
      ballsLeft,
      requiredRunRate: ballsLeft === 0 ? null : round(runRate(need, ballsLeft)),
    };
  }
  return facts;
}

// A short version of the facts for one commentary line: the innings being played, the batters
// and bowler in this ball, the last few balls and the chase. About a quarter of the size of the
// full facts, which matters when every ball gets a line. bowler is the name of this ball's bowler.
export function commentaryFacts(facts, bowler) {
  const live = facts.innings[facts.now.innings - 1] ?? facts.innings.at(-1);
  const names = new Set([facts.now.striker, facts.now.nonStriker, live.lastWicket?.name].filter(Boolean));
  const short = {
    format: facts.format,
    result: facts.result,
    innings: live.innings,
    battingTeam: live.battingTeam,
    bowlingTeam: live.bowlingTeam,
    score: { runs: live.runs, wickets: live.wickets, overs: live.overs, runRate: live.runRate },
    batters: live.batting.filter((batter) => names.has(batter.name)),
    bowler: live.bowling.find((figures) => figures.name === bowler) ?? null,
    partnership: live.partnership,
    lastWicket: live.lastWicket,
    thisOver: facts.now.thisOver,
    lastBalls: facts.lastBalls.slice(-6),
  };
  if (live.innings === 2) {
    const first = facts.innings[0];
    short.firstInnings = { battingTeam: first.battingTeam, runs: first.runs, wickets: first.wickets, overs: first.overs };
  }
  if (facts.chase) short.chase = facts.chase;
  return short;
}

// What the data can never answer. Said to the AI so it refuses these instead of guessing.
export const NOT_IN_THE_DATA = [
  'anything about earlier matches, seasons or careers',
  'venue, pitch, weather, crowd, toss or umpires',
  'player ages, records, rankings or background',
  'predictions of who will win, beyond what the numbers say now',
];

// Every number the AI says must appear in the facts (or the question), whether it is written
// in digits ("23") or in words ("twenty-three", "a fifty", "his century"). Cricket's own words
// for scores count too: a "fifty" or "half-century" is 50, a "century" or "hundred" is 100.
// "one" is left out on purpose: it is mostly not a number ("one of the best", "this one").
// This is a guard, not the main defence: the prompt and the refusal rule do most of the work.
const UNITS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const CRICKET = [[/\bdouble[\s-]+(?:century|hundred|ton)\b/g, 200], [/\bhalf[\s-]+centur(?:y|ies)\b/g, 50], [/\b(?:centur(?:y|ies)|hundreds?|tons?)\b/g, 100]];
const TENS_WORDS = Object.keys(TENS).join('|');
const UNIT_WORDS = Object.keys(UNITS).concat('one').join('|');
const SINGLE_WORDS = [...Object.keys(UNITS), ...Object.keys(TEENS), ...Object.keys(TENS)].join('|');

export function numbersIn(text) {
  let rest = text.toLowerCase();
  const found = [];
  const take = (pattern, value) => {
    rest = rest.replace(pattern, (...match) => {
      found.push(typeof value === 'function' ? value(...match) : value);
      return ' ';
    });
  };
  for (const [pattern, value] of CRICKET) take(pattern, value);
  // "twenty-three", "forty one"
  take(new RegExp(`\\b(${TENS_WORDS})[\\s-]+(${UNIT_WORDS})\\b`, 'g'), (_, tens, unit) => TENS[tens] + (UNITS[unit] ?? 1));
  take(new RegExp(`\\b(${SINGLE_WORDS})(?:es|s)?\\b`, 'g'), (word, base) => UNITS[base] ?? TEENS[base] ?? TENS[base]);
  take(/\d+(?:\.\d+)?/g, (digits) => Number(digits));
  return found;
}

export function unknownNumbers(text, ...sources) {
  const allowed = new Set(sources.flatMap((source) => numbersIn(typeof source === 'string' ? source : JSON.stringify(source))));
  return numbersIn(text).filter((number) => !allowed.has(number));
}
