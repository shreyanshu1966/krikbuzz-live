import { ballSymbol, describeBall, runsFromBall } from '@krikbuzz/engine';
import { Fragment, useState } from 'react';
import { Ball } from './Ball.jsx';

const OPEN_OVERS = 2; // the latest overs shown ball by ball; older ones fold into one line

// Puts balls into overs, newest over first and newest ball first.
function groupByOver(balls) {
  const groups = [];
  for (const ball of balls.toReversed()) {
    const key = `${ball.cycle}-${ball.innings}-${ball.over}`;
    if (groups.at(-1)?.key !== key) groups.push({ key, over: ball.over, innings: ball.innings, bowler: ball.bowler, balls: [] });
    groups.at(-1).balls.push(ball);
  }
  return groups;
}

const MOMENTS = { W: 'wicket', 6: 'six', 4: 'four' };

// lines: commentary by ball seq. Until a ball's line arrives, it shows the plain one.
export function Feed({ balls, lines }) {
  const [chosen, setChosen] = useState(() => new Map()); // over key -> open, for overs the fan opened or closed

  if (balls.length === 0) {
    return (
      <div className="empty">
        <p><strong>The first ball is on its way.</strong></p>
        <p className="quiet-text">Every ball shows up here the moment it’s bowled.</p>
      </div>
    );
  }

  const groups = groupByOver(balls);
  const toggle = (key, open) => setChosen((map) => new Map(map).set(key, !open));

  return (
    <div className="feed">
      {groups.map((group, index) => {
        const runs = group.balls.reduce((total, ball) => total + runsFromBall(ball), 0);
        const wickets = group.balls.filter((ball) => ball.wicketType).length;
        const open = chosen.get(group.key) ?? index < OPEN_OVERS;
        const listId = `over-${group.key}`;
        // A heading where the overs move from one innings to the one before it.
        const newInnings = index > 0 && groups[index - 1].innings !== group.innings;
        return (
          <Fragment key={group.key}>
            {newInnings && <h3 className="feed-innings">{group.innings === 1 ? 'First innings' : 'Second innings'}</h3>}
            <section className={open ? 'feed-over open' : 'feed-over'} aria-label={`Innings ${group.innings}, over ${group.over}`}>
              <h3>
                <button className="over-toggle" aria-expanded={open} aria-controls={listId} onClick={() => toggle(group.key, open)}>
                  <span className="over-text">
                    <span className="over-name">Over {group.over}</span>
                    <span className="over-sum">
                      {group.bowler} · <strong>{runs}</strong> {runs === 1 ? 'run' : 'runs'}
                      {wickets > 0 && <strong className="over-wkts">, {wickets} {wickets === 1 ? 'wicket' : 'wickets'}</strong>}
                    </span>
                  </span>
                  {/* Folded: the balls of the over as small chips, in the order they were bowled. */}
                  {!open && (
                    <span className="over-chips" aria-hidden="true">
                      {group.balls.toReversed().map((ball) => <Ball key={ball.seq} symbol={ballSymbol(ball)} />)}
                    </span>
                  )}
                  <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                </button>
              </h3>
              {open && (
                <ol id={listId}>
                  {group.balls.map((ball) => {
                    const symbol = ballSymbol(ball);
                    return (
                      <li key={ball.seq} className={MOMENTS[symbol] ? `moment-row ${MOMENTS[symbol]}` : undefined}>
                        <Ball symbol={symbol} />
                        {/* Over 17 in the data is written 16.x, because 16 overs are complete. */}
                        <span className="feed-num">{ball.over - 1}.{ball.ballInOver}</span>
                        <BallLine ball={ball} line={lines?.get(ball.seq)} />
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </Fragment>
        );
      })}
    </div>
  );
}

function BallLine({ ball, line }) {
  if (line?.source !== 'ai') return <span className="ball-text">{describeBall(ball)}</span>;
  return (
    <span className="ball-text">
      {line.text} <span className="ai-tag" title="AI commentary">AI</span>
    </span>
  );
}
