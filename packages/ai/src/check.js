import { lastName } from '@krikbuzz/engine';

// Checks a commentary line against the ball it describes. The number check (facts.js) can't
// catch "SIX!" on a ball that went for four, because 6 is always somewhere in the facts. So
// this reads the line for events (boundaries, wickets, extras) and names, and compares them
// with the ball. Returns a reason the line is wrong, or null when it fits.
//
// It errs on the side of dropping a line: a dropped line only means the plain line stays.

const SIX = /\b(six|sixer|maximum)\b|\binto the (stands|crowd)\b|\bover the ropes?\b/i;
const FOUR = /\b(for|a|another|cracking|crisp|glorious|lovely)\s+four\b|\bfours?!|\bfour runs?\b/i;
const BOUNDARY = /\bboundary\b|\bto the (rope|fence)\b/i;
// Words that say someone is out. "Wickets in hand" and "wicketkeeper" don't count.
const WICKET = /\b(wicket(?![- ]?keep)(?!s)|dismissed|dismissal|caught|lbw|stumped|run out|bowled him|clean bowled|castled|departs|walks back|has to go|he'?s gone|out!|is out|holes out|edges? and gone|timber)\b/i;
const WIDE = /\b(a wide|wide ball|called wide|signals? (a )?wide|wided)\b/i;
const NO_BALL = /\bno[- ]?ball\b|\bfree hit\b|\bovers?tepp/i;

export function lineProblem(line, ball, { allowedNames = [], matchNames = [] } = {}) {
  const runs = ball.runsBat ?? 0;
  const isSix = !ball.extraType && runs === 6;
  const isFour = !ball.extraType && runs === 4;
  const out = Boolean(ball.wicketType);

  if (SIX.test(line) && !isSix) return 'it mentions a six that did not happen';
  if (FOUR.test(line) && !isFour) return 'it mentions a four that did not happen';
  if (BOUNDARY.test(line) && !isFour && !isSix) return 'it mentions a boundary that did not happen';
  if (WICKET.test(line) && !out) return 'it mentions a wicket that did not happen';
  if (out && !WICKET.test(line) && !/\bout\b/i.test(line)) return 'it misses the wicket';
  if (WIDE.test(line) && ball.extraType !== 'wide') return 'it mentions a wide that was not bowled';
  if (NO_BALL.test(line) && ball.extraType !== 'noball') return 'it mentions a no-ball that was not bowled';

  // A player from this match who has nothing to do with this ball.
  const allowed = new Set([ball.striker, ball.nonStriker, ball.bowler, ball.playerOut, ...allowedNames].filter(Boolean).map(lastName));
  for (const name of new Set(matchNames.map(lastName))) {
    if (!allowed.has(name) && new RegExp(`\\b${escape(name)}\\b`).test(line)) return `it names ${name}, who is not in this ball`;
  }
  return null;
}

// Every player named in the full facts (both innings' batting and bowling).
export function namesInFacts(facts) {
  return (facts.innings ?? []).flatMap((innings) => [
    ...(innings.batting ?? []).map((batter) => batter.name),
    ...(innings.bowling ?? []).map((bowler) => bowler.name),
  ]);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
