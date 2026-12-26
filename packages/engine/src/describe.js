import { runsFromBall } from './score.js';

const WICKETS = { caught: 'caught', bowled: 'bowled', lbw: 'lbw', stumped: 'stumped', runout: 'run out' };
const EXTRAS = { wide: 'wide', noball: 'no-ball', bye: 'bye', legbye: 'leg bye' };

export const lastName = (name) => name.split(' ').at(-1);
export const howOut = (wicketType) => WICKETS[wicketType] ?? 'not out';

// A plain sentence made only from the ball's data.
export function describeBall(ball) {
  const start = `${lastName(ball.bowler)} to ${lastName(ball.striker)}`;
  if (ball.wicketType) return `${start}, ${lastName(ball.playerOut)} is out, ${WICKETS[ball.wicketType]}`;
  const runs = runsFromBall(ball);
  const runsText = `${runs} ${runs === 1 ? 'run' : 'runs'}`;
  if (ball.extraType) return `${start}, ${EXTRAS[ball.extraType]}, ${runsText}`;
  if (runs === 0) return `${start}, no run`;
  if (runs === 4) return `${start}, four`;
  if (runs === 6) return `${start}, six`;
  return `${start}, ${runsText}`;
}

// Everything that makes a ball what it is, as one string: two balls with the same fingerprint
// get the same commentary. Used to check a line written ahead still fits the ball bowled.
export function ballFingerprint(ball) {
  return [ball.innings, ball.over, ball.ballInOver, ball.striker, ball.nonStriker, ball.bowler,
    ball.runsBat, ball.extras, ball.extraType ?? '', ball.wicketType ?? '', ball.playerOut ?? ''].join('|');
}
