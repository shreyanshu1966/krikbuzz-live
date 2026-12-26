import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall, createMatch, nextBall } from '@krikbuzz/engine';
import { buildFacts, numbersIn, outsideTheData, quickAnswer, unknownNumbers } from '../src/index.js';

function factsAfter(count, seed = 1) {
  let state = seed;
  const random = () => ((state = (state * 16807) % 2147483647) / 2147483647); // repeatable
  let score = createMatch({ teamA: 'Mumbai Mavericks', teamB: 'Chennai Chargers', cycle: 1 });
  const balls = [];
  for (let seq = 1; seq <= count; seq += 1) {
    const ball = { ...nextBall(score, random), seq, matchId: 'demo' };
    balls.push(ball);
    score = applyBall(score, ball);
  }
  return buildFacts(score, balls);
}

const QUESTIONS = ['What is the score?', 'Who is the top scorer?', 'best bowler?', 'Who is batting?', 'who is bowling now',
  'last wicket?', 'current partnership', 'run rate?', 'How many runs do they need?', 'What is the target?'];

test('common questions get an answer whose every number is in the facts', () => {
  for (const count of [30, 130, 200]) {
    const facts = factsAfter(count);
    for (const question of QUESTIONS) {
      const answer = quickAnswer(facts, question);
      if (answer === null) continue; // e.g. no bowler between overs
      assert.deepEqual(unknownNumbers(answer, facts), [], `${question} -> ${answer}`);
    }
  }
});

test('the score answer is the live score', () => {
  const facts = factsAfter(40);
  const live = facts.innings.at(-1);
  assert.match(quickAnswer(facts, 'score?'), new RegExp(`${live.battingTeam} are ${live.runs}/${live.wickets} after ${live.overs} overs`));
});

test('a player is answered by surname, with their figures', () => {
  const facts = factsAfter(60);
  const batter = facts.innings[0].batting[0];
  const surname = batter.name.split(' ').at(-1);
  const answer = quickAnswer(facts, `how is ${surname.toLowerCase()} doing?`);
  assert.ok(answer.startsWith(batter.name), answer);
  assert.ok(numbersIn(answer).includes(batter.runs), answer);
});

test('the future, "why", and open questions are left to the AI', () => {
  const facts = factsAfter(60);
  for (const question of ['What will the final score be?', 'Who will win?', 'Why did they lose wickets?', 'Describe the match', 'What is the weather?']) {
    assert.equal(quickAnswer(facts, question), null, question);
  }
});

test('in the first innings there is no target yet', () => {
  assert.match(quickAnswer(factsAfter(20), 'what is the target?'), /no target yet/);
});

test('questions the data can never answer are caught before any answer is built', () => {
  for (const question of ['How old is the top scorer?', 'What\'s the career average of the top scorer?', 'What was the score in the last match?', 'Who won the toss?', 'Where is the pitch report?']) {
    assert.equal(outsideTheData(question), true, question);
  }
  for (const question of ['What is the score?', 'What is the batting average rate?', 'Who is the top scorer?', 'How many wickets in the last over?']) {
    assert.equal(outsideTheData(question), false, question);
  }
});
