import { buildFacts } from '@krikbuzz/ai';
import { describeBall } from '@krikbuzz/engine';
import { ballsWithoutCommentary, saveCommentary, scoreAfterBall } from '@krikbuzz/store';

// Writes a commentary line for every ball, apart from the loop that bowls them.
//
// Fans get each ball the moment it is saved and see a plain line made from the ball's data
// ("Rao to Desai, four"). This then writes the AI's line, and the page swaps it in.
// If the AI is off, slow, over its daily budget or says something the facts don't back up,
// the plain line is saved instead, so every ball still gets exactly one line.
export function createCommentator({ db, ai, notifier, matchId, log = console, maxAtOnce = 3, freshForMs = 10_000 }) {
  const working = new Set(); // seqs being written now
  const earlierLines = []; // the last few AI lines, so it doesn't repeat itself
  let ticking = false;

  async function writeLine(ball) {
    let text = describeBall(ball);
    let source = 'plain';
    const fresh = Date.now() - new Date(ball.at).getTime() < freshForMs;
    if (ai && fresh) {
      try {
        const { score, balls } = await scoreAfterBall(db, ball);
        text = await ai.commentary(buildFacts(score, balls), ball, earlierLines);
        source = 'ai';
        earlierLines.push(text);
        if (earlierLines.length > 3) earlierLines.shift();
      } catch (error) {
        log.warn(`Plain commentary for ball ${ball.seq}: ${error.message}`);
      }
    }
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
