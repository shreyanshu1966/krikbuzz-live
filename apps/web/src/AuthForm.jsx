import { useState } from 'react';
import { api } from './api.js';

export function AuthForm({ onDone }) {
  const [isSignup, setIsSignup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try {
      onDone(await api(isSignup ? '/auth/signup' : '/auth/login', { method: 'POST', body }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const action = isSignup ? 'Sign up' : 'Log in';
  return (
    <section aria-labelledby="auth-title">
      <h2 id="auth-title">{action}</h2>
      <p>You need an account to predict and chat.</p>
      <form onSubmit={submit}>
        {isSignup && (
          <label>
            Name
            <input name="name" autoComplete="name" maxLength={50} required />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Password{isSignup && ' (at least 6 characters)'}
          <input
            name="password"
            type="password"
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            minLength={isSignup ? 6 : undefined}
            maxLength={128}
            required
          />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button disabled={busy}>{busy ? 'Please wait…' : action}</button>
      </form>
      <button
        className="quiet"
        onClick={() => {
          setIsSignup(!isSignup);
          setError('');
        }}
      >
        {isSignup ? 'I already have an account' : 'Create an account'}
      </button>
    </section>
  );
}
