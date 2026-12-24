import { useEffect, useState } from 'react';
import { api } from './api.js';

// The leaderboard and the fan's own predictions. They only change when an over ends,
// so they are fetched then, not on every ball.
export function usePlay(matchId, score, token) {
  const [board, setBoard] = useState(null); // null until loaded
  const [mine, setMine] = useState([]);
  const [error, setError] = useState('');
  // 'all': every run of the demo added up (never resets). 'match': the run being played now.
  const [scope, setScope] = useState('all');

  // Changes once per over (and when a new match or innings starts).
  const innings = score?.innings.at(-1);
  const overKey = score && `${score.cycle}-${score.innings.length}-${Math.floor(innings.legalBalls / 6)}-${Boolean(score.result)}`;
  const loaded = board !== null;

  useEffect(() => {
    if (!overKey) return undefined;
    let stopped = false;
    // When an over ends every fan asks at once. A random wait of up to a second spreads that out.
    // A fan switching the board's view wants it now.
    const wait = loaded && board?.scope === scope ? Math.random() * 1000 : 0;
    const timer = setTimeout(async () => {
      try {
        const [nextBoard, own] = await Promise.all([
          api(`/matches/${matchId}/leaderboard?scope=${scope}`, { token }),
          token ? api(`/matches/${matchId}/predictions`, { token }) : { predictions: [] },
        ]);
        if (stopped) return;
        setBoard(nextBoard);
        setMine(own.predictions);
        setError('');
      } catch (err) {
        if (!stopped) setError(err.message);
      }
    }, wait);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // `loaded` only decides the first wait, so it is left out of the list on purpose.
  }, [matchId, overKey, token, scope]);

  // A new prediction shows at once; the next fetch brings its points.
  const addMine = (prediction) => setMine((list) => [prediction, ...list]);
  return { board: board?.scope === scope ? board : null, mine, error, addMine, scope, setScope };
}
