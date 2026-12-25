import { oversText, runRate } from './score.js';

// The end of an innings: three highlights picked from the data, and a plain summary.
// The AI may write a livelier summary, but the highlights always come from here.

// An innings is finished once the next one has started, or the match has a result.
export function finishedInnings(match) {
  return match.innings.filter((innings, index) => index < match.innings.length - 1 || match.result !== null);
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function topScorer(innings) {
  const [name, batter] = Object.entries(innings.batters).sort(([, a], [, b]) => b.runs - a.runs || a.balls - b.balls)[0];
  const boundaries = [batter.fours && plural(batter.fours, 'four'), batter.sixes && plural(batter.sixes, 'six')].filter(Boolean);
  return {
    kind: 'bat',
    title: 'Top score',
    text: `${name} ${batter.runs}${batter.out ? '' : '*'} off ${plural(batter.balls, 'ball')}${boundaries.length ? `, ${boundaries.join(' and ')}` : ''}`,
  };
}

function bestBowler(innings) {
  const [name, bowler] = Object.entries(innings.bowlers).sort(
    ([, a], [, b]) => b.wickets - a.wickets || runRate(a.runs, a.balls) - runRate(b.runs, b.balls),
  )[0];
  return {
    kind: 'bowl',
    title: 'Best bowling',
    text: `${name} ${bowler.wickets}/${bowler.runs} in ${oversText(bowler.balls)} overs`,
  };
}

function biggestOver(innings) {
  let best = 0;
  innings.overs.forEach((over, index) => {
    if (over.runs > innings.overs[best].runs) best = index;
  });
  const over = innings.overs[best];
  return {
    kind: 'over',
    title: 'Biggest over',
    text: `Over ${best + 1} went for ${plural(over.runs, 'run')}${over.wickets ? ` and ${plural(over.wickets, 'wicket')}` : ''}`,
  };
}

// index is 0 for the first innings, 1 for the second.
export function inningsHighlights(match, index) {
  const innings = match.innings[index];
  return [topScorer(innings), bestBowler(innings), biggestOver(innings)];
}

export function plainSummary(match, index) {
  const innings = match.innings[index];
  // Ten wickets is "all out" in cricket, not "for 10".
  const score = innings.wickets === 10 ? `${innings.runs} all out` : `${innings.runs} for ${innings.wickets}`;
  const total = `${innings.battingTeam} made ${score} in ${oversText(innings.legalBalls)} overs`;
  if (index === 0) return `${total}. ${innings.bowlingTeam} need ${innings.runs + 1} to win.`;
  return `${total}. ${match.result ?? ''}`.trim();
}
