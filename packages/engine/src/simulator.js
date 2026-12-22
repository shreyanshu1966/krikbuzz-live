import { createMatch } from './score.js';
import { squads } from './squads.js';

// Relative chances when no wicket falls, chosen to give T20 scores of about 160 for 6 or 7.
const OUTCOMES = [
  [325, {}],
  [355, { runsBat: 1 }],
  [70, { runsBat: 2 }],
  [5, { runsBat: 3 }],
  [120, { runsBat: 4 }],
  [55, { runsBat: 6 }],
  [32, { extras: 1, extraType: 'wide' }],
  [5, { extras: 1, extraType: 'noball' }],
  [4, { extras: 1, extraType: 'bye' }],
  [9, { extras: 1, extraType: 'legbye' }],
];
const WICKETS = [
  [58, { wicketType: 'caught' }],
  [22, { wicketType: 'bowled' }],
  [11, { wicketType: 'lbw' }],
  [3, { wicketType: 'stumped' }],
  [6, { wicketType: 'runout' }],
];
const WICKET_CHANCE = 0.055;

function pickWeighted(options, random) {
  const total = options.reduce((sum, [weight]) => sum + weight, 0);
  let point = random() * total;
  for (const [weight, value] of options) {
    point -= weight;
    if (point < 0) return value;
  }
  return options.at(-1)[1];
}

// The eligible bowler with the fewest balls bowled. Six bowlers sharing the work this way
// can never pass four overs each, and nobody bowls two overs in a row.
function pickBowler(innings, random) {
  const ballsBowled = (name) => innings.bowlers[name]?.balls ?? 0;
  const eligible = squads[innings.bowlingTeam].slice(-6).filter((name) => name !== innings.lastBowler);
  const fewest = Math.min(...eligible.map(ballsBowled));
  const choices = eligible.filter((name) => ballsBowled(name) === fewest);
  return choices[Math.floor(random() * choices.length)];
}

// Invents the next ball. Pass your own random function to get repeatable matches in tests.
export function nextBall(match, random = Math.random) {
  const current = match.result ? createMatch({ ...match, cycle: match.cycle + 1 }) : match;
  const innings = current.innings.at(-1);
  const outcome = pickWeighted(random() < WICKET_CHANCE ? WICKETS : OUTCOMES, random);

  let playerOut = null;
  if (outcome.wicketType) {
    const nonStrikerOut = outcome.wicketType === 'runout' && random() < 0.5;
    playerOut = nonStrikerOut ? innings.nonStriker : innings.striker;
  }

  return {
    cycle: current.cycle,
    innings: current.innings.length,
    over: Math.floor(innings.legalBalls / 6) + 1,
    // The legal ball being attempted, 1 to 6. After a wide, the same number is bowled again.
    ballInOver: (innings.legalBalls % 6) + 1,
    striker: innings.striker,
    nonStriker: innings.nonStriker,
    bowler: innings.bowler ?? pickBowler(innings, random),
    runsBat: 0,
    extras: 0,
    extraType: null,
    wicketType: null,
    ...outcome,
    playerOut,
  };
}
