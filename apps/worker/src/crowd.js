import { ensureDemoFans, getBallsSince, saveMessage } from '@krikbuzz/store';

// Simulated fans who chat while the demo match plays, so the chat is not empty between real
// visitors. The chat says so in a note above the messages; they are made by ensureDemoFans,
// cannot log in, and post straight to the chat (no rate limit, no AI, no cost).
//
// What they say is a written list. Reactions to a six, a four or a wicket come a second or
// three after the ball, and never name a player or a number, so they can't be wrong about
// the match. Between events they post a general line every 10 to 25 seconds.

export const DEMO_FANS = ['Aarav K', 'Meera S', 'Rohan P', 'Isha N', 'Kabir D', 'Ananya R', 'Vihaan M', 'Diya T', 'Arjun B', 'Naina G', 'Dev L', 'Tara J'];

export const LINES = {
  six: ['SIX! What a hit!', 'That has gone miles!', 'Out of the ground!', 'Clean striking, that one', 'Six! The crowd is on its feet', 'Massive!'],
  four: ['Cracking shot, four!', 'Pure timing, that', 'Found the gap perfectly', 'Four more, lovely stuff', 'That raced away', 'Beautiful shot'],
  wicket: ['Gone! Big wicket!', 'And that is the breakthrough', 'Oh no, that is a huge one', 'He has to go, what a ball', 'Wicket! This game is on', 'Did not see that coming'],
  general: [
    'This is a proper game', 'Edge of the seat stuff', 'Anyone else glued to this?', 'Great bowling this over',
    'The fielding has been sharp', 'Can feel the pressure building', 'What a match to watch', 'Every run counts here',
    'Good tempo from the batters', 'Nice and tight from the bowlers', 'Hope this goes to the last over', 'Love this format',
  ],
  cheer: ['Come on {team}!', 'Go {team}!', '{team} can win this', 'Let us go {team}!'],
};

const pick = (list, random) => list[Math.floor(random() * list.length)];

// tick() is called every second or so. now and random can be replaced in tests.
export function createCrowd({ db, notifier, matchId, random = Math.random, now = Date.now, log = console }) {
  let fans = null;
  let lastSeq = null;
  let nextChatAt = null;
  let lastFan = null;
  let ticking = false;
  const queue = []; // reactions waiting for their moment: { kind, at }
  const recent = []; // the last lines used, so a line isn't repeated at once

  function nextGap() {
    return 10_000 + random() * 15_000;
  }

  function line(kind, teams) {
    const options = LINES[kind].filter((text) => !recent.includes(text.replace('{team}', teams[0])));
    const text = pick(options.length ? options : LINES[kind], random).replace('{team}', pick(teams, random));
    recent.push(text);
    if (recent.length > 15) recent.shift();
    return text;
  }

  async function post(text) {
    const choices = fans.filter((fan) => fan.id !== lastFan);
    const fan = pick(choices, random);
    lastFan = fan.id;
    await saveMessage(db, { matchId, user: fan, text, status: 'shown' });
    await notifier?.publish(matchId);
  }

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      fans ??= await ensureDemoFans(db, DEMO_FANS);
      const { rows } = await db.query('SELECT last_seq, team_a, team_b FROM matches WHERE id = $1', [matchId]);
      if (!rows[0]) return;
      const { last_seq: seq, team_a: a, team_b: b } = rows[0];
      // The first look, or a match that started again: react to what happens from now on.
      if (lastSeq === null || seq < lastSeq) lastSeq = seq;
      nextChatAt ??= now() + 3000;

      if (seq > lastSeq) {
        for (const ball of await getBallsSince(db, matchId, lastSeq, 20)) {
          lastSeq = ball.seq;
          const kind = ball.wicketType ? 'wicket' : ball.runsBat === 6 ? 'six' : ball.runsBat === 4 ? 'four' : null;
          if (kind && random() < 0.7) queue.push({ kind, at: now() + 1000 + random() * 3000 });
        }
      }

      // A reaction whose moment has come (and isn't stale) goes first.
      while (queue.length && now() - queue[0].at > 15_000) queue.shift();
      if (queue.length && queue[0].at <= now()) {
        await post(line(queue.shift().kind, [a, b]));
        nextChatAt = Math.max(nextChatAt, now() + 5000);
      } else if (now() >= nextChatAt) {
        await post(line(random() < 0.25 ? 'cheer' : 'general', [a, b]));
        nextChatAt = now() + nextGap();
      }
    } catch (error) {
      log.error?.(`Crowd chat failed: ${error.message}`);
    } finally {
      ticking = false;
    }
  }

  return { tick };
}
