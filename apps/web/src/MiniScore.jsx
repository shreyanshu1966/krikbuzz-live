import { oversText } from '@krikbuzz/engine';

// A slim bar that sticks to the top once the big scoreboard has scrolled out of view.
// It is hidden from screen readers, because the big scoreboard already says the same.
export function MiniScore({ score, isLive, show }) {
  const innings = score.innings.at(-1);
  return (
    <div className={show ? 'mini show' : 'mini'} aria-hidden="true">
      <div className="wrap">
        <span className={isLive ? 'dot' : 'dot waiting'} />
        <strong>{innings.battingTeam}</strong>
        <span className="mini-score">{innings.runs}/{innings.wickets}</span>
        <span>({oversText(innings.legalBalls)})</span>
        {score.target && !score.result && <span className="mini-need">Need {score.target - innings.runs}</span>}
      </div>
    </div>
  );
}
