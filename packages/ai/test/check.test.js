import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineProblem } from '../src/index.js';

const ball = (extra = {}) => ({ striker: 'Rohan Iyer', nonStriker: 'Dev Patil', bowler: 'Arjun Rao', runsBat: 0, extraType: null, wicketType: null, ...extra });
const names = { matchNames: ['Rohan Iyer', 'Dev Patil', 'Arjun Rao', 'Kabir Shah', 'Vikram Nair'] };

test('a line that fits the ball passes', () => {
  assert.equal(lineProblem('Rao to Iyer, defended back down the pitch.', ball(), names), null);
  assert.equal(lineProblem('Iyer launches it over the ropes, what a hit!', ball({ runsBat: 6 }), names), null);
  assert.equal(lineProblem('Cracking four through the covers from Iyer.', ball({ runsBat: 4 }), names), null);
  assert.equal(lineProblem('Iyer is caught at long-on, Rao strikes!', ball({ wicketType: 'caught', playerOut: 'Rohan Iyer' }), names), null);
  assert.equal(lineProblem('Rao strays down leg, called wide.', ball({ extraType: 'wide', extras: 1 }), names), null);
  assert.equal(lineProblem('Seven wickets in hand, the wicketkeeper gathers cleanly.', ball(), names), null);
});

test('a line with an event that did not happen is dropped', () => {
  assert.match(lineProblem('SIX! Iyer clears the rope.', ball({ runsBat: 4 }), names), /six/);
  assert.match(lineProblem('Another four for Iyer.', ball({ runsBat: 1 }), names), /four/);
  assert.match(lineProblem('Iyer finds the boundary.', ball({ runsBat: 2 }), names), /boundary/);
  assert.match(lineProblem('Iyer is caught behind!', ball({ runsBat: 1 }), names), /wicket/);
  assert.match(lineProblem('Rao oversteps, no-ball!', ball(), names), /no-ball/);
  assert.match(lineProblem('That one is called wide.', ball(), names), /wide/);
});

test('a wicket the line misses, or a player not in the ball, is dropped', () => {
  assert.match(lineProblem('Iyer pushes it into the off side.', ball({ wicketType: 'bowled', playerOut: 'Rohan Iyer' }), names), /misses the wicket/);
  assert.match(lineProblem('Shah takes a sharp catch... no, he drops it.', ball(), names), /Shah/);
  // A name the line was given (the last wicket, say) is fine.
  assert.equal(lineProblem('Iyer steadies things after Nair fell.', ball(), { ...names, allowedNames: ['Vikram Nair'] }), null);
});
