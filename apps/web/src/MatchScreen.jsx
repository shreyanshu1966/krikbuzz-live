import { useEffect, useRef, useState } from 'react';
import { Ask } from './Ask.jsx';
import { CatchUp } from './CatchUp.jsx';
import { Chat } from './Chat.jsx';
import { Feed } from './Feed.jsx';
import { Leaderboard } from './Leaderboard.jsx';
import { OfflineBanner } from './OfflineBanner.jsx';
import { MiniScore } from './MiniScore.jsx';
import { Predict } from './Predict.jsx';
import { OverChart, Scoreboard } from './Scoreboard.jsx';
import { Scorecard } from './Scorecard.jsx';
import { Summaries, useSummaries } from './Summaries.jsx';
import { useMatch } from './useMatch.js';
import { useOnline } from './useOnline.js';
import { usePlay } from './usePlay.js';

// Phones and tablets: one panel at a time, picked from the tab bar (at the bottom on phones).
// Desktops: three columns. Predict on the left; commentary or scorecard in the middle;
// chat or "Ask the match" on the right, each pair switched with a toggle.
const PANELS = [
  { id: 'feed', label: 'Live', icon: <path d="M4 12h3l3-7 4 14 3-7h3" /> },
  { id: 'play', label: 'Predict', icon: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></> },
  { id: 'ask', label: 'Ask', icon: <><path d="M5 5h14v10H10l-5 4z" /><path d="M10 9.5a2 2 0 1 1 2.5 1.9V12" /></> },
  { id: 'chat', label: 'Chat', icon: <path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h5" /> },
  { id: 'scorecard', label: 'Card', icon: <path d="M5 4h14v16H5zM9 9h6M9 13h6M9 17h3" /> },
];

export function MatchScreen({ matchId, session, onLogin, home = 0 }) {
  const token = session?.token ?? null;
  const { match, error, live, chat, chatError, lines, savedAt, missed, addOwnMessage } = useMatch(matchId);
  const online = useOnline();
  const play = usePlay(matchId, match?.score, token);
  const summaries = useSummaries(matchId, match?.score);
  const [tab, setTab] = useState('feed');
  const [mainView, setMainView] = useState('feed');
  const [sideView, setSideView] = useState('chat');

  // The header logo was clicked: back to the views the page opens with.
  useEffect(() => {
    if (!home) return;
    setTab('feed');
    setMainView('feed');
    setSideView('chat');
  }, [home]);
  const boardRef = useRef(null);
  const moment = useMoment(match);
  // The small score bar appears once the big score has scrolled out of view.
  const scoreRef = useRef(null);
  const scoreVisible = useIsVisible(scoreRef, match !== null);

  if (!match) {
    return (
      <div className="notice" role={error ? 'alert' : 'status'}>
        {error ? (
          <>
            <p><strong>{online ? error : 'You’re offline.'}</strong></p>
            <p>{online ? 'Trying again…' : 'The match will load when you’re back online.'}</p>
          </>
        ) : (
          <p className="loading">Loading the match…</p>
        )}
      </div>
    );
  }

  const isLive = live;
  // Desktop only: which panel each switchable column shows.
  const desk = (shown) => (shown ? 'on' : 'off');

  function openTab(id) {
    setTab(id);
    // Start the new panel at its top, not wherever the last one was scrolled to.
    const board = boardRef.current;
    if (board && window.scrollY > board.offsetTop - 120) window.scrollTo({ top: board.offsetTop - 120 });
  }

  return (
    <>
      <OfflineBanner online={online} live={live} savedAt={savedAt} />
      <CatchUp missed={missed} />
      <MiniScore score={match.score} isLive={isLive} show={!scoreVisible} />
      <Scoreboard match={match} isLive={isLive} online={online} moment={moment} scoreRef={scoreRef} />
      <nav className="tabs" aria-label="Match sections">
        {PANELS.map((panel) => (
          <button key={panel.id} aria-current={tab === panel.id ? 'page' : undefined} onClick={() => openTab(panel.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{panel.icon}</svg>
            <span>{panel.label}</span>
          </button>
        ))}
      </nav>
      <div className="board" ref={boardRef}>
        <div className="col col-play">
          <section className="panel play" data-active={tab === 'play'} data-desk="on" aria-labelledby="play-title">
            <h2 id="play-title">Predict the over</h2>
            <Predict matchId={matchId} score={match.score} mine={play.mine} token={token} onLogin={onLogin} onSaved={play.addMine} />
            <div className="leaders-head">
              <h3 className="leaders-title">Leaderboard</h3>
              <Toggle small label="Leaderboard" value={play.scope} onChange={play.setScope} options={[['all', 'Overall'], ['match', 'This match']]} />
            </div>
            <Leaderboard board={play.board} error={play.error} />
          </section>
        </div>

        <div className="col col-main">
          <Toggle label="Main view" value={mainView} onChange={setMainView} options={[['feed', 'Commentary'], ['scorecard', 'Scorecard']]} />
          <section className="panel feed-panel" data-active={tab === 'feed'} data-desk={desk(mainView === 'feed')} aria-labelledby="feed-title">
            <h2 id="feed-title" className="panel-title">Ball by ball</h2>
            <Summaries summaries={summaries} />
            <Feed balls={match.balls} lines={lines} />
          </section>
          <section className="panel card-panel" data-active={tab === 'scorecard'} data-desk={desk(mainView === 'scorecard')} aria-labelledby="card-title">
            <h2 id="card-title" className="panel-title">Scorecard</h2>
            {/* On wide screens the chart is in the scoreboard. */}
            <div className="card-chart narrow-only">
              <h3>Runs per over</h3>
              <OverChart overs={match.score.innings.at(-1).overs} />
            </div>
            <Scorecard score={match.score} />
          </section>
        </div>

        {/* Last in the page, so the keyboard goes through the match first. */}
        <div className="col col-social">
          <Toggle label="Fan view" value={sideView} onChange={setSideView} options={[['chat', 'Chat'], ['ask', 'Ask the match']]} />
          <section className="panel chat-panel" data-active={tab === 'chat'} data-desk={desk(sideView === 'chat')} aria-labelledby="chat-title">
            <h2 id="chat-title" className="panel-title">Chat</h2>
            <Chat matchId={matchId} chat={chat} error={chatError} token={token} onLogin={onLogin} onSent={addOwnMessage} />
          </section>
          <section className="panel ask-panel" data-active={tab === 'ask'} data-desk={desk(sideView === 'ask')} aria-labelledby="ask-title">
            <h2 id="ask-title" className="panel-title">Ask the match</h2>
            <Ask matchId={matchId} token={token} />
          </section>
        </div>
      </div>
    </>
  );
}

// Two buttons that pick what a desktop column shows. Hidden on smaller screens, where the tabs do this.
function Toggle({ label, value, onChange, options, small = false }) {
  return (
    <div className={small ? 'toggle small' : 'toggle'} role="group" aria-label={label}
      style={{ '--n': options.length, '--i': Math.max(0, options.findIndex(([id]) => id === value)) }}>
      {options.map(([id, text]) => (
        <button key={id} aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  );
}

// A four, six or wicket that arrives while the fan watches gets a big moment on screen.
// Balls that were already there when the page loaded don't.
function useMoment(match) {
  const firstSeq = useRef(null);
  const [moment, setMoment] = useState(null);
  const lastBall = match?.balls.at(-1);

  useEffect(() => {
    if (!lastBall) return;
    firstSeq.current ??= lastBall.seq;
    if (lastBall.seq === firstSeq.current) return;
    const kind = lastBall.wicketType ? 'wicket' : { 4: 'four', 6: 'six' }[lastBall.runsBat];
    if (!kind) return;
    setMoment({ kind, seq: lastBall.seq });
    const timer = setTimeout(() => setMoment(null), 2200);
    return () => clearTimeout(timer);
  }, [lastBall]);

  return moment;
}

// True while the element is on screen.
function useIsVisible(ref, ready) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (!ready || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, ready]);
  return visible;
}
