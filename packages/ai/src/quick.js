import { howOut, lastName } from '@krikbuzz/engine';

// Answers the common questions in code, straight from the facts, so they are exact, instant
// and free, and work with no AI key. quickAnswer returns the answer, or null when the question
// needs the AI (or is one nobody can answer, which the AI then refuses).
//
// It reads the question by keywords. Anything about the future or "why" goes to the AI,
// which refuses predictions, so "what will the final score be?" never gets today's score.

const FUTURE = /\b(will|would|predict|prediction|going to|gonna|should|could|why|if|chance|odds|expect)\b/i;

// Questions the match data can never answer. The route refuses these in code, before anything
// else, so "how old is the top scorer?" is never answered with the top scorer's runs.
const OUTSIDE_THE_DATA = /\b(how old|age|born|birthday|birthplace|career|lifetime|ipl|test matches?|odis?|world cup|last (match|game|season|year)|previous (match|game|season)|earlier (match|game)|yesterday|last time|toss|venue|stadium|ground|pitch|weather|rain|umpires?|referee|captain'?s? (age|salary)|salary|price|ranking)\b/i;

export const outsideTheData = (question) => OUTSIDE_THE_DATA.test(question);

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const sixes = (count) => `${count} ${count === 1 ? 'six' : 'sixes'}`;
const scoreText = (innings) => `${innings.battingTeam} are ${innings.runs}/${innings.wickets} after ${innings.overs} overs`;
const batterText = (batter) => `${batter.name} ${batter.runs} off ${plural(batter.balls, 'ball')}`;
const bowlerText = (bowler) => `${bowler.name} ${bowler.wickets}/${bowler.runs} in ${bowler.overs} overs`;

function live(facts) {
  return facts.innings[facts.now.innings - 1] ?? facts.innings.at(-1);
}

function chaseText(facts) {
  const { chase } = facts;
  if (!chase) return '';
  const team = live(facts).battingTeam;
  return ` ${team} need ${plural(chase.runsNeeded, 'run')} from ${plural(chase.ballsLeft, 'ball')} to reach ${chase.target}${chase.requiredRunRate === null ? '' : `, a required rate of ${chase.requiredRunRate}`}.`;
}

const resultText = (facts) => (facts.result ? ` ${facts.result}.` : '');

// Each intent: a test on the question, and the answer it gives.
const INTENTS = [
  {
    test: /\b(required|asking) (run )?rate\b|\bhow many (runs )?(do|does) .* need\b|\b(target|to win|chase|chasing|need)\b/i,
    answer(facts) {
      if (facts.chase) return chaseText(facts).trim();
      if (facts.result) return null;
      return `There is no target yet: ${live(facts).battingTeam} are batting first. ${scoreText(live(facts))}.`;
    },
  },
  {
    test: /\b(top|highest|leading) (run[- ]?)?scorer\b|\bmost runs\b|\bhighest score\b|\bbest bat(ter|sman|smen)?\b/i,
    answer(facts) {
      const batters = facts.innings.flatMap((innings) => innings.batting.map((batter) => ({ ...batter, team: innings.battingTeam })));
      if (!batters.length) return null;
      const top = batters.reduce((best, batter) => (batter.runs > best.runs || (batter.runs === best.runs && batter.balls < best.balls) ? batter : best));
      return `The top scorer is ${top.name} of ${top.team}, with ${top.runs} off ${plural(top.balls, 'ball')} (${plural(top.fours, 'four')}, ${sixes(top.sixes)}).`;
    },
  },
  {
    test: /\bbest bowl(er|ing)\b|\bmost wickets\b|\b(top|leading) wicket[- ]?taker\b|\bbest figures\b/i,
    answer(facts) {
      const bowlers = facts.innings.flatMap((innings) => innings.bowling.map((bowler) => ({ ...bowler, team: innings.bowlingTeam })));
      if (!bowlers.length) return null;
      const best = bowlers.reduce((top, bowler) => (bowler.wickets > top.wickets || (bowler.wickets === top.wickets && bowler.runs < top.runs) ? bowler : top));
      return `The best bowler so far is ${best.name} of ${best.team}, with ${best.wickets}/${best.runs} in ${best.overs} overs (economy ${best.economy}).`;
    },
  },
  {
    test: /\bwho('?s| is| are)? (batting|at the crease|on strike)\b|\bbatting now\b|\bat the crease\b|\bon strike\b|\bcurrent batters?\b/i,
    answer(facts) {
      if (facts.result) return null;
      const innings = live(facts);
      const find = (name) => innings.batting.find((batter) => batter.name === name);
      const striker = find(facts.now.striker);
      const other = find(facts.now.nonStriker);
      if (!striker || !other) return null;
      return `${batterText(striker)} and ${batterText(other)} are batting for ${innings.battingTeam}. ${lastName(striker.name)} is on strike.`;
    },
  },
  {
    test: /\bwho('?s| is)? bowling\b|\bbowling now\b|\bcurrent bowler\b/i,
    answer(facts) {
      if (facts.result || facts.now.bowler === 'between overs') return null;
      const figures = live(facts).bowling.find((bowler) => bowler.name === facts.now.bowler);
      return figures ? `${bowlerText(figures)} is bowling for ${live(facts).bowlingTeam}.` : `${facts.now.bowler} is bowling.`;
    },
  },
  {
    test: /\blast wicket\b|\blatest wicket\b|\bwho (got|just got|was) out\b|\bwho fell\b/i,
    answer(facts) {
      const wicket = live(facts).lastWicket;
      if (!wicket) return `No wicket has fallen yet in this innings. ${scoreText(live(facts))}.`;
      const how = {
        bowled: `bowled by ${wicket.bowler}`,
        lbw: `lbw to ${wicket.bowler}`,
        caught: `caught off ${wicket.bowler}`,
        stumped: `stumped off ${wicket.bowler}`,
        runout: 'run out',
      }[wicket.how] ?? howOut(wicket.how);
      return `The last wicket was ${wicket.name} for ${wicket.runs} off ${plural(wicket.balls, 'ball')}, ${how}.`;
    },
  },
  {
    test: /\bpartnership\b/i,
    answer(facts) {
      if (facts.result) return null;
      const { runs, balls } = live(facts).partnership;
      return `The current partnership is ${plural(runs, 'run')} off ${plural(balls, 'ball')}.`;
    },
  },
  {
    test: /\b(current )?run ?rate\b|\brpo\b/i,
    answer(facts) {
      const innings = live(facts);
      return `${innings.battingTeam} are scoring at ${innings.runRate} an over: ${innings.runs}/${innings.wickets} after ${innings.overs} overs.${chaseText(facts)}`;
    },
  },
  {
    test: /\bscore\b|\bscorecard\b|\bhow many runs\b|\bwhere are we\b|\bwhat'?s happening\b|\bupdate\b/i,
    answer(facts) {
      const innings = live(facts);
      const first = facts.innings.length === 2 ? ` In the first innings ${facts.innings[0].battingTeam} made ${facts.innings[0].runs}/${facts.innings[0].wickets}.` : '';
      return `${scoreText(innings)}, a run rate of ${innings.runRate}.${chaseText(facts)}${first}${resultText(facts)}`.trim();
    },
  },
];

// A question about one player, by full name or surname: their batting and bowling today.
function playerAnswer(facts, question) {
  const people = new Map();
  for (const innings of facts.innings) {
    for (const batter of innings.batting) people.set(batter.name, { ...people.get(batter.name), batting: batter, team: innings.battingTeam });
    for (const bowler of innings.bowling) people.set(bowler.name, { ...people.get(bowler.name), bowling: bowler, team: people.get(bowler.name)?.team ?? innings.bowlingTeam });
  }
  const asked = [...people.keys()].filter((name) => new RegExp(`\\b(${escape(name)}|${escape(lastName(name))})\\b`, 'i').test(question));
  if (asked.length !== 1) return null; // nobody, or two (a comparison): the AI does those
  const name = asked[0];
  const { batting, bowling, team } = people.get(name);
  const parts = [];
  if (batting) {
    const battingNow = batting.status.startsWith('batting');
    const how = batting.status.startsWith('out') ? ` (${batting.status})` : battingNow ? ', not out and still batting' : ', not out';
    parts.push(`${name} (${team}) ${battingNow ? 'has' : 'made'} ${batting.runs} off ${plural(batting.balls, 'ball')}${how}, with ${plural(batting.fours, 'four')} and ${sixes(batting.sixes)}.`);
  }
  if (bowling) parts.push(`${batting ? 'With the ball' : `${name} (${team}) has bowled`}: ${bowling.wickets}/${bowling.runs} in ${bowling.overs} overs, economy ${bowling.economy}.`);
  return parts.join(' ') || null;
}

export function quickAnswer(facts, question) {
  if (FUTURE.test(question)) return null;
  const player = playerAnswer(facts, question);
  if (player) return player;
  for (const intent of INTENTS) {
    if (intent.test.test(question)) return intent.answer(facts);
  }
  return null;
}

// What the code can answer, for when there is no AI to answer the rest.
export const QUICK_HELP = 'Without the AI I can answer: the score, the target and required rate, who is batting or bowling, the top scorer, the best bowler, the last wicket, the partnership, and any player’s figures.';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
