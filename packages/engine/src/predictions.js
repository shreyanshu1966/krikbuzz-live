// "How many runs in this over?" Fans pick a bucket before the over starts.
// Runs in an over include extras (a wide counts), as on any scorecard.

export const BUCKETS = ['0-5', '6-10', '11+'];

export function bucketFor(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

// 10 for the right bucket, 3 for the bucket next to it, 0 otherwise.
export function pointsFor(pick, actual) {
  const distance = Math.abs(BUCKETS.indexOf(pick) - BUCKETS.indexOf(actual));
  if (distance === 0) return 10;
  if (distance === 1) return 3;
  return 0;
}

// Can a fan still predict this over? It locks the moment its first ball is bowled
// (a wide counts: the over has started). Returns a reason when it can't.
export function predictionClosed(match, innings, over) {
  if (match.result) return 'This match is over. The next one starts in a moment.';
  const current = match.innings.length;
  if (innings < current) return 'That innings is over.';
  if (innings > current) return null; // the second innings, while the first is still on
  const now = match.innings[current - 1];
  // Overs started so far: the complete ones, plus the one in progress if a bowler is on.
  const started = Math.floor(now.legalBalls / 6) + (now.bowler === null ? 0 : 1);
  if (over <= started) return 'That over has started. Predictions lock when the first ball is bowled.';
  return null;
}

// The soonest over a fan can still predict: the next one to start. Null when the match is over.
export function nextOpenOver(match) {
  if (match.result) return null;
  const current = match.innings.length;
  const now = match.innings[current - 1];
  const started = Math.floor(now.legalBalls / 6) + (now.bowler === null ? 0 : 1);
  if (started < 20) return { innings: current, over: started + 1 };
  return current === 1 ? { innings: 2, over: 1 } : null;
}

// After a ball, has the over it belongs to just ended? Returns its runs, or null.
// An over ends after six legal balls, or early when the innings ends.
// `after` is the score with this ball applied.
export function finishedOver(after, ball) {
  const innings = after.innings[ball.innings - 1];
  const inningsEnded = after.innings.length > ball.innings || after.result !== null;
  const sixBalls = innings.legalBalls === ball.over * 6;
  if (!sixBalls && !inningsEnded) return null;
  return innings.overs[ball.over - 1]?.runs ?? 0;
}
