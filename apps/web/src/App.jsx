import { useState } from 'react';
import { AuthForm } from './AuthForm.jsx';
import { loadSession, saveSession } from './session.js';
import Logo from './Logo.jsx';

export function App() {
  const [session, setSession] = useState(loadSession);
  const [showLogin, setShowLogin] = useState(false);

  function changeSession(next) {
    saveSession(next);
    setSession(next);
    setShowLogin(false);
  }

  return (
    <>
      <header className="top">
        <div className="wrap">
          <h1><a className="home" href="/"><Logo /></a></h1>
          {session ? (
            <div className="account">
              <span>{session.user.name}</span>
              <button className="ghost" onClick={() => changeSession(null)}>Log out</button>
            </div>
          ) : (
            <button className="ghost" onClick={() => setShowLogin(!showLogin)}>
              {showLogin ? 'Back' : 'Log in'}
            </button>
          )}
        </div>
      </header>
      {showLogin ? (
        <main className="wrap auth">
          <AuthForm onDone={changeSession} />
        </main>
      ) : (
        <main className="wrap">
          <p className="notice">The live match centre is on its way.</p>
        </main>
      )}
      <footer className="wrap">A demo match with invented players. Every ball is simulated.</footer>
    </>
  );
}
