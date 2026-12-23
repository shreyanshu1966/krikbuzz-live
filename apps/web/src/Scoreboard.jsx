import { describeBall, howOut, lastName, oversText, runRate } from '@krikbuzz/engine';
import { Ball } from './Ball.jsx';

const MOMENT_TEXT = { four: 'Four!', six: 'Six!', wicket: 'Wicket!' };

export function Scoreboard({ match, isLive, online = true, moment, scoreRef }) {
  const { score } = match;
  const innings = score.innings.at(-1);
  const lastBall = match.balls.at(-1);

  return (
    <section className={moment ? `hero glow-${moment.kind}` : 'hero'} aria-label="Live score">
      <div className="wrap hero-grid">
        <div className="hero-score" ref={scoreRef}>
          <div className="hero-top">
            <p className="teams">
              {score.teamA} <span>v</span> {score.teamB}
            </p>
            <span className={isLive ? 'status' : 'status waiting'}>{isLive ? 'Live' : online ? 'Reconnecting' : 'Offline'}</span>
          </div>
          <h2 className="batting">
            {innings.battingTeam}
            {score.innings.length === 2 && <span>, chasing {score.target}</span>}
          </h2>
          <p className="score">
            {innings.runs}
            <span>/{innings.wickets}</span>
          </p>
          <p className="overs">
            {oversText(innings.legalBalls)} overs <span>·</span> run rate {runRate(innings.runs, innings.legalBalls).toFixed(2)}
          </p>
          <Situation score={score} innings={innings} />
        </div>

        <div className="hero-players">
          <div className="this-over">
            <div className="over-head">
              <h3>This over</h3>
              {moment && (
                <p key={moment.seq} className={`moment ${moment.kind}`} aria-hidden="true">
                  {MOMENT_TEXT[moment.kind]}
                </p>
              )}
            </div>
            <div className="over-balls">
              {innings.thisOver.length === 0 ? (
                <span className="quiet-text">New over coming up</span>
              ) : (
                innings.thisOver.map((symbol, index) => <Ball key={index} symbol={symbol} />)
              )}
            </div>
          </div>
          {!score.result && <Batters innings={innings} />}
          <Facts innings={innings} />
        </div>

        <div className="hero-chart wide-only">
          <h3>Runs per over</h3>
          <OverChart overs={innings.overs} />
        </div>
      </div>
      {/* Screen readers hear wickets only, not every ball. */}
      <p className="sr-only" role="status">
        {lastBall?.wicketType && `Wicket. ${describeBall(lastBall)}. ${innings.runs} for ${innings.wickets}.`}
      </p>
    </section>
  );
}

function Situation({ score, innings }) {
  if (score.result) return <p className="situation">{score.result}</p>;
  const ballsLeft = 120 - innings.legalBalls;

  if (!score.target) {
    // Simple arithmetic on the current run rate, labelled as such.
    const projected = Math.round(innings.runs + runRate(innings.runs, innings.legalBalls) * (ballsLeft / 6));
    return (
      <p className="situation">
        {innings.legalBalls < 30 ? 'First innings' : `At this rate: ${projected}`}
      </p>
    );
  }

  const needed = score.target - innings.runs;
  const required = runRate(needed, ballsLeft).toFixed(2);
  return (
    <>
      <p className="situation">
        Need {needed} from {ballsLeft} {ballsLeft === 1 ? 'ball' : 'balls'}
        <span> · required {required}</span>
      </p>
      <div className="chase" role="img" aria-label={`${innings.runs} of ${score.target} runs`}>
        <div style={{ width: `${Math.min(100, (innings.runs / score.target) * 100)}%` }} />
      </div>
    </>
  );
}

function Batters({ innings }) {
  const { striker, nonStriker, batters, bowlers } = innings;
  const bowlerName = innings.bowler ?? innings.lastBowler;
  const bowler = bowlerName && bowlers[bowlerName];
  const strikeRate = (b) => (b.balls === 0 ? '0.0' : ((b.runs / b.balls) * 100).toFixed(1));

  return (
    <table className="mini-table">
      <thead>
        <tr><th scope="col">Batting</th><th scope="col">R</th><th scope="col">B</th><th scope="col">SR</th></tr>
      </thead>
      <tbody>
        {[striker, nonStriker].map((name) => (
          <tr key={name}>
            <th scope="row">
              {name}
              {name === striker && <span className="strike" aria-label="on strike"> *</span>}
            </th>
            <td><strong>{batters[name].runs}</strong></td>
            <td>{batters[name].balls}</td>
            <td>{strikeRate(batters[name])}</td>
          </tr>
        ))}
      </tbody>
      {bowler && (
        <tbody className="bowling">
          <tr>
            <th scope="row">{bowlerName}<span className="quiet-text"> bowling</span></th>
            <td colSpan="3">
              <strong>{bowler.wickets}/{bowler.runs}</strong> ({oversText(bowler.balls)})
            </td>
          </tr>
        </tbody>
      )}
    </table>
  );
}

function Facts({ innings }) {
  const { partnership, lastWicket } = innings;
  return (
    <dl className="facts">
      <div>
        <dt>Partnership</dt>
        <dd>{partnership.runs} ({partnership.balls})</dd>
      </div>
      {lastWicket && (
        <div>
          <dt>Last wicket</dt>
          <dd>
            {lastName(lastWicket.name)} {lastWicket.runs} ({lastWicket.balls}), {howOut(lastWicket.how)}
          </dd>
        </div>
      )}
    </dl>
  );
}

// One bar per over. Pink dots mark the wickets that fell in it.
export function OverChart({ overs }) {
  if (overs.length === 0) return <p className="quiet-text">The chart starts with the first over.</p>;
  const tallest = Math.max(12, ...overs.map((over) => over.runs));
  return (
    <ol className="chart" aria-label="Runs scored in each over">
      {Array.from({ length: 20 }, (_, index) => {
        const over = overs[index];
        return (
          <li key={index} aria-hidden={over ? undefined : 'true'}>
            {over && (
              <>
                <span className="sr-only">
                  Over {index + 1}: {over.runs} runs{over.wickets > 0 && `, ${over.wickets} wickets`}
                </span>
                <span className="bar" style={{ height: `${(over.runs / tallest) * 100}%` }}>
                  {Array.from({ length: over.wickets }, (_, w) => <i key={w} />)}
                </span>
              </>
            )}
            <span className="tick">{(index + 1) % 5 === 0 ? index + 1 : ''}</span>
          </li>
        );
      })}
    </ol>
  );
}
