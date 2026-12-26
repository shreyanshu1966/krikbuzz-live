import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanText, hasAbuse } from '../src/words.js';

// A labelled set: every message must be blocked by the lists, or pass them, as labelled.
// "Pass" means the lists let it through; the AI still reads it when there is a key.
const BLOCK = [
  'fuck this team', 'FUCK', 'what the fuuuuck', 'f u c k you', 'f.u.c.k', 'f**k off', 'f*ck', 'sh1t bowling', 'this is sh!t',
  'b1tch', 'you @sshole', 'bullshit umpiring', 'motherfucker', 'fucking hell', 'stfu', 'kys', 'go kill yourself',
  'Kill Yourself loser', 'you idiot', 'moron captain', 'madarchod', 'matherchod', 'bhainchod', 'bhenchod umpire', 'behenchod', 'chutiya hai ye', 'gandu',
  'bsdk', 'teri maa ki', 'randi', 'harami bowler', 'मादरचोद', 'ये चूतिया है', 'nigga', 'faggot', 'retard', 'dickhead', 'c**t',
];
const PASS = [
  'What a shot!', 'Six! Into the stands', 'He killed that ball', 'death overs are coming', 'a dead bat there', 'Out! Caught at slip',
  'Scunthorpe would love this', 'cocktail of spin and pace', 'we need to assess the pitch', 'class innings', '4 runs and a 6',
  '4s and 6s everywhere', 'he is on 45*', 'Niger and Nigeria', 'a niggle in his hamstring', 'Shitake mushrooms at the ground',
  'Dhoni finishes it off in style', 'Kohli is the GOAT', 'rohit bhai kya shot hai', 'kya baat hai yaar', 'chod do yaar', 'usko chod', 'come on India!!!',
  'Gandhi Maidan', 'at 1st slip', 'T20 cricket', 'bowled him with a beauty', 'he is killing it today',
  'आज तो मज़ा आ गया', 'Laura is my friend', 'mumbai 145/3', 'what a catch!!',
];

test('the lists block every abusive message in the set', () => {
  for (const text of BLOCK) assert.equal(hasAbuse(text), true, `should block: ${text}`);
});

test('the lists let every friendly message in the set through', () => {
  for (const text of PASS) assert.equal(hasAbuse(text), false, `should pass: ${text}`);
});

test('disguises are read as the words they hide', () => {
  assert.equal(cleanText('sh1t'), 'shit');
  assert.equal(cleanText('f u c k'), 'fuck');
  assert.equal(cleanText('4 runs'), '4 runs');
  assert.equal(cleanText('Out!'), 'out!');
});
