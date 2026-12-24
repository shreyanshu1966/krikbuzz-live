import { BUCKETS, nextOpenOver } from '@krikbuzz/engine';
import { useState } from 'react';
import { api } from './api.js';

// "How many runs in the next over?" Three buttons, open until that over's first ball.
export function Predict({ matchId, score, mine, token, onLogin, onSaved }) {
  const target = nextOpenOver(score);
  const targetKey = target && `${score.cycle}-${target.innings}-${target.over}`;
  const [state, setState] = useState({ key: null, busy: false, error: '' });
  // A new over clears the last error.
  const { busy, error } = state.key === targetKey ? state : { busy: false, error: '' };

  if (!target) {
    return <p className="predict-closed">No overs left to predict. A new match starts in a moment.</p>;
  }

  const picked = mine.find((p) => p.cycle === score.cycle && p.innings === target.innings && p.over === target.over);
  const now = score.innings.at(-1);
  const ballsLeft = now.bowler === null ? 0 : 6 - (now.legalBalls % 6);
  const chase = target.innings === 2 && score.innings.length === 1 ? ' of the chase' : '';

  async function choose(bucket) {
    setState({ key: targetKey, busy: true, error: '' });
    try {
      const { prediction } = await api(`/matches/${matchId}/predictions`, {
        method: 'POST',
        token,
        body: { innings: target.innings, over: target.over, bucket },
      });
      onSaved(prediction);
      setState({ key: targetKey, busy: false, error: '' });
    } catch (err) {
      setState({ key: targetKey, busy: false, error: err.message });
    }
  }

  return (
    <div className="predict">
      <div className="predict-head">
        <h3>Over {target.over}{chase}: how many runs?</h3>
        <p className={ballsLeft === 0 ? 'lock soon' : 'lock'}>
          {ballsLeft === 0 ? 'Locks at the next ball' : `Locks in about ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`}
        </p>
      </div>
      <div className="buckets" role="group" aria-label={`Runs in over ${target.over}`}>
        {BUCKETS.map((bucket) => (
          <button
            key={bucket}
            aria-pressed={picked?.bucket === bucket}
            disabled={!token || busy || Boolean(picked)}
            onClick={() => choose(bucket)}
          >
            {bucket}
            <small>runs</small>
          </button>
        ))}
      </div>
      {!token ? (
        <p className="predict-note">
          <button className="quiet" onClick={onLogin}>Log in</button> to predict. 10 points for the right range, 3 for the one next to it.
        </p>
      ) : picked ? (
        <p className="predict-note" role="status">Locked in: {picked.bucket} runs. Good luck!</p>
      ) : (
        <p className="predict-note">10 points for the right range, 3 for the one next to it.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <Results mine={mine} cycle={score.cycle} currentInnings={score.innings.length} />
    </div>
  );
}

// The innings is only named when it isn't the one being played.
function overLabel(p, currentInnings) {
  if (p.innings === currentInnings) return `Over ${p.over}`;
  return p.innings === 2 ? `Chase, over ${p.over}` : `First innings, over ${p.over}`;
}

function Results({ mine, cycle, currentInnings }) {
  const recent = mine.filter((p) => p.cycle === cycle).slice(0, 5);
  if (recent.length === 0) return null;
  return (
    <div className="results">
      <h3>Your picks</h3>
      <ul>
        {recent.map((p) => (
          <li key={`${p.innings}-${p.over}`}>
            <span>{overLabel(p, currentInnings)} · {p.bucket}</span>
            {p.points === null ? (
              <span className="quiet-text">waiting</span>
            ) : (
              <span className={`points p${p.points}`}>{p.overRuns} runs · +{p.points}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
