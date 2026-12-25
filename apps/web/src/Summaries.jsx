import { finishedInnings } from '@krikbuzz/engine';
import { useEffect, useState } from 'react';
import { api } from './api.js';

// Line icons in the same style as the tab bar. They are decoration: each highlight says what it is in words.
const ICONS = {
  bat: <><path d="M17 2l5 5-11 11-5-5z" /><path d="M8.5 15.5L3 21" /></>,
  bowl: <><circle cx="12" cy="12" r="8" /><path d="M8.5 5.2c2.2 4.2 2.2 9.4 0 13.6M15.5 5.2c-2.2 4.2-2.2 9.4 0 13.6" /></>,
  over: <><path d="M4 20h16" /><path d="M7 20v-5M12 20v-9M17 20V6" /></>,
};

// Loads the summaries when an innings ends. The worker may still be writing one (the AI can
// take a few seconds), so it looks again every 3 seconds until all have arrived.
export function useSummaries(matchId, score) {
  const expected = score ? finishedInnings(score).length : 0;
  const cycle = score?.cycle;
  const [state, setState] = useState({ cycle: null, summaries: [] });

  useEffect(() => {
    if (!expected) return undefined;
    let stopped = false;
    let timer;
    let tries = 0;
    async function load() {
      try {
        const data = await api(`/matches/${matchId}/summaries`);
        if (stopped) return;
        if (data.cycle === cycle) setState(data);
        if (data.cycle === cycle && data.summaries.length >= expected) return;
      } catch {
        // ignore and look again
      }
      tries += 1;
      if (tries < 20 && !stopped) timer = setTimeout(load, 3000);
    }
    load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [matchId, cycle, expected]);

  return state.cycle === cycle ? state.summaries : [];
}

// The latest innings summary first.
export function Summaries({ summaries }) {
  if (summaries.length === 0) return null;
  return (
    <div className="summaries">
      {summaries.toReversed().map((summary) => (
        <article key={summary.innings} className="summary" aria-labelledby={`summary-${summary.innings}`}>
          <h3 id={`summary-${summary.innings}`}>
            {summary.innings === 1 ? 'First innings' : 'Second innings'} summary
            {summary.source === 'ai' && <span className="ai-tag">AI summary</span>}
          </h3>
          <p>{summary.text}</p>
          <ul>
            {summary.highlights.map((item) => (
              <li key={item.kind}>
                <span className={`hl-icon ${item.kind}`} aria-hidden="true">
                  <svg viewBox="0 0 24 24">{ICONS[item.kind]}</svg>
                </span>
                <span><strong>{item.title}</strong> {item.text}</span>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
