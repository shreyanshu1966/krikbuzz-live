import { buildFacts } from '@krikbuzz/ai';
import { finishedInnings, inningsHighlights, plainSummary } from '@krikbuzz/engine';
import { getSummaries, loadMatch, saveSummary } from '@krikbuzz/store';

// Writes the summary of each innings once it ends. The three highlights always come from the
// engine; the AI only writes the few sentences beside them, with the plain summary as fallback.
export function createSummarizer({ db, ai, notifier, matchId, log = console }) {
  let ticking = false;

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const match = await loadMatch(db, matchId);
      if (!match) return;
      const { score } = match;
      const have = new Set((await getSummaries(db, matchId, score.cycle)).map((summary) => summary.innings));
      // finishedInnings keeps the first innings first, so the index is the innings' index.
      for (const index of finishedInnings(score).keys()) {
        if (have.has(index + 1)) continue;
        const highlights = inningsHighlights(score, index);
        let text = plainSummary(score, index);
        let source = 'plain';
        if (ai) {
          try {
            text = await ai.summary(buildFacts(score, match.balls), index + 1, highlights);
            source = 'ai';
          } catch (error) {
            log.warn(`Plain summary for innings ${index + 1}: ${error.message}`);
          }
        }
        const saved = await saveSummary(db, { matchId, cycle: score.cycle, innings: index + 1, text, highlights, source });
        if (saved) await notifier?.publish(matchId, match.lastSeq);
      }
    } finally {
      ticking = false;
    }
  }

  return { tick, busy: () => ticking };
}
