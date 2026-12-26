import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.js';

const MAX = 280;
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

// Match chat. New messages arrive over the live connection (see useMatch).
export function Chat({ matchId, chat, error: loadError, token, onLogin, onSent }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0); // after "slow down", counts down to 0
  const [sentIds, setSentIds] = useState(() => new Set());
  const listRef = useRef(null);
  const nearBottom = useRef(true);

  useEffect(() => {
    if (waitSeconds <= 0) return undefined;
    const timer = setTimeout(() => setWaitSeconds((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [waitSeconds]);

  // Keep the newest message in view, unless the fan has scrolled up to read.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && nearBottom.current) list.scrollTop = list.scrollHeight;
  }, [chat]);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { message } = await api(`/matches/${matchId}/chat`, { method: 'POST', token, body: { text } });
      setText('');
      setSentIds((ids) => new Set(ids).add(message.id));
      nearBottom.current = true;
      onSent(message);
    } catch (err) {
      // 422: the moderator said no. The text stays, so the fan can change it.
      if (err.status === 429) setWaitSeconds(Math.max(1, Math.ceil((err.data?.retryAfterMs ?? 10_000) / 1000)));
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <p className="chat-note quiet-text">Some fans here are simulated for the demo. Messages you send are real.</p>
      <ol
        ref={listRef}
        className="chat-list"
        role="log"
        aria-label="Chat messages"
        tabIndex={0}
        onScroll={(event) => {
          const list = event.currentTarget;
          nearBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
        }}
      >
        {chat === null && <li className={loadError ? 'error' : 'quiet-text'}>{loadError || 'Loading chat…'}</li>}
        {chat?.length === 0 && <li className="chat-empty quiet-text">No messages yet. Say hello!</li>}
        {chat?.map((message, index) => {
          // Messages from the same fan within two minutes share one name line.
          const before = chat[index - 1];
          const follows = before && before.name === message.name && new Date(message.at) - new Date(before.at) < 120_000;
          const classes = [sentIds.has(message.id) && 'mine', follows && 'follows'].filter(Boolean).join(' ');
          return (
            <li key={message.id} className={classes || undefined}>
              <p className={follows ? 'chat-meta sr-only' : 'chat-meta'}>
                <strong>{message.name}</strong> <time dateTime={message.at}>{time.format(new Date(message.at))}</time>
              </p>
              <p className="chat-text">{message.text}</p>
            </li>
          );
        })}
      </ol>
      {token ? (
        <form className="chat-form" onSubmit={send}>
          <label className="sr-only" htmlFor="chat-input">Message</label>
          <input
            id="chat-input"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={MAX}
            placeholder="Say something nice…"
            autoComplete="off"
            aria-describedby="chat-help"
          />
          <button disabled={busy || waitSeconds > 0 || text.trim() === ''}>
            {busy ? 'Checking…' : waitSeconds > 0 ? `Wait ${waitSeconds}s` : 'Send'}
          </button>
          <p id="chat-help" className={error ? 'error chat-help' : 'quiet-text chat-help'} role={error ? 'alert' : undefined}>
            {error || (text.length > MAX - 40 ? `${MAX - text.length} characters left` : 'Up to 5 messages every 10 seconds. Keep it friendly.')}
          </p>
        </form>
      ) : (
        <p className="chat-login"><button onClick={onLogin}>Log in to chat</button></p>
      )}
    </div>
  );
}

