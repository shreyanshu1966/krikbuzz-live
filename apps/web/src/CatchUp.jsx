import { useEffect, useState } from 'react';

const SHOW_MS = 10_000;
const count = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

// "While you were away": after a reconnect, what the missed balls added up to.
// missed comes from useMatch and changes (a new "at") with every reconnect.
export function CatchUp({ missed }) {
  const [shown, setShown] = useState(null);

  useEffect(() => {
    if (!missed) return undefined;
    setShown(missed);
    const timer = setTimeout(() => setShown(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [missed]);

  if (!shown) return null;
  const parts = [count(shown.runs, 'run')];
  if (shown.wickets) parts.push(count(shown.wickets, 'wicket'));
  if (shown.fours) parts.push(count(shown.fours, 'four'));
  if (shown.sixes) parts.push(count(shown.sixes, 'six', 'sixes'));
  return (
    <p className="catch-up" role="status">
      <span><strong>Back live.</strong> You missed {count(shown.balls, 'ball')}: {parts.join(', ')}. They’re in the feed below.</span>
      <button type="button" onClick={() => setShown(null)} aria-label="Dismiss">×</button>
    </p>
  );
}
