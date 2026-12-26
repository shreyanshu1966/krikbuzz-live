import { ballFingerprint, describeBall } from '@krikbuzz/engine';
import { ballsWithoutCommentary, getBankLine, saveCommentary } from '@krikbuzz/store';

// Writes a commentary line for every ball, apart from the loop that bowls them.
//
// Fans get each ball the moment it is saved and see a plain line made from the ball's data
// ("Rao to Desai, four"). This then saves the ball's AI line, and the page swaps it in:
//   1. The line written ahead for this ball's slot (the commentary bank: see
//      scripts/build-bank.js), if its fingerprint shows it was written for this very ball.
//   2. Otherwise a line written now, from the ball's data, if the ball is fresh.
//   3. Otherwise, or if the AI is off, slow, over budget or wrong, the plain line.
// Every ball gets exactly one line.
export function createCommentator({ db, ai, notifier, matchId, log = console, maxAtOnce = 3, freshForMs = 10_000 }) {
  const working = new Set(); // seqs being written now
  const earlierLines = []; // the last few live lines, so it doesn't repeat itself
  let ticking = false;

  async function writeLine(ball) {
    let text = await getBankLine(db, ball.slot, ballFingerprint(ball));
    let source = text ? 'ai' : 'plain';
    const fresh = Date.now() - new Date(ball.at).getTime() < freshForMs;
    if (!text && ai && fresh) {
      try {
        text = await ai.commentary(ball, { earlierLines });
        source = 'ai';
        earlierLines.push(text);
        if (earlierLines.length > 3) earlierLines.shift();
      } catch (error) {
        log.warn(`Plain commentary for ball ${ball.seq}: ${error.message}`);
      }
    }
    text ??= describeBall(ball);
    const saved = await saveCommentary(db, { matchId, seq: ball.seq, text, source });
    if (saved) await notifier?.publish(matchId, ball.seq);
  }

  // Looks for balls without a line and starts writing them. Never waits for the AI itself.
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      for (const ball of await ballsWithoutCommentary(db, matchId)) {
        if (working.has(ball.seq)) continue;
        // Old balls get the plain line straight away; new ones wait for a free AI slot.
        const fresh = Date.now() - new Date(ball.at).getTime() < freshForMs;
        if (ai && fresh && working.size >= maxAtOnce) continue;
        working.add(ball.seq);
        writeLine(ball)
          .catch((error) => log.error(`Could not save commentary for ball ${ball.seq}: ${error.message}`))
          .finally(() => working.delete(ball.seq));
      }
    } finally {
      ticking = false;
    }
  }

  return { tick, busy: () => working.size > 0 };
}
