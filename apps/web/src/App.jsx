import { useState } from 'react';
import { AuthForm } from './AuthForm.jsx';
import { MatchScreen } from './MatchScreen.jsx';
import { loadSession, saveSession } from './session.js';
import Logo from './Logo.jsx';
import { WicketAlerts } from './WicketAlerts.jsx';

export function App() {
  const [session, setSession] = useState(loadSession);
  const [showLogin, setShowLogin] = useState(false);
  const [home, setHome] = useState(0); // goes up each time the logo is clicked

  // The logo goes back to the match as it first opens: login closed, Live tab, top of the page.
  // The page isn't reloaded, so the live connection stays open.
  function goHome(event) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return; // let new-tab clicks through
    event.preventDefault();
    setShowLogin(false);
    setHome((count) => count + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function changeSession(next) {
    saveSession(next);
    setSession(next);
    setShowLogin(false);
  }

  return (
    <>
      <a className="skip" href="#match">Skip to the match</a>
      <header className="top">
        <div className="wrap">
          <h1><a className="home" href="/" onClick={goHome}><Logo /></a></h1>
          <WicketAlerts matchId="demo" session={session} onLogin={() => setShowLogin(true)} />
          {session ? (
            <div className="account">
              <span>{session.user.name}</span>
              <button className="ghost" onClick={() => changeSession(null)}>Log out</button>
            </div>
          ) : (
            <button className="ghost" onClick={() => setShowLogin(!showLogin)}>
              {showLogin ? 'Back to the match' : 'Log in'}
            </button>
          )}
        </div>
      </header>
      {showLogin && (
        <main className="wrap auth">
          <AuthForm onDone={changeSession} />
        </main>
      )}
      {/* Hidden, not removed, while logging in: the live connection stays open. */}
      <main id="match" tabIndex={-1} hidden={showLogin}>
        <MatchScreen
          matchId="demo"
          session={session}
          home={home}
          onLogin={() => {
            setShowLogin(true);
            window.scrollTo(0, 0);
          }}
        />
      </main>
      <footer className="wrap">A demo match with invented players. Every ball is simulated.</footer>
    </>
  );
}
