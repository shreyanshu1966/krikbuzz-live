import { useEffect, useState } from 'react';
import { api } from './api.js';
import { speak, useVoice } from './useVoice.js';

const MAX = 200;
const IDEAS = ['What’s the required run rate?', 'Who is the top scorer?', 'How did the last wicket fall?', 'Who has the best economy?'];

// "Ask the match": questions answered from the live score only.
export function Ask({ matchId, token }) {
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState([]); // newest first
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [waitSeconds, setWaitSeconds] = useState(0);

  useEffect(() => {
    if (waitSeconds <= 0) return undefined;
    const timer = setTimeout(() => setWaitSeconds((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [waitSeconds]);

  // A spoken question is sent as soon as the fan stops talking, and its answer is read aloud.
  const voice = useVoice((heard, final) => {
    const text = (heard.charAt(0).toUpperCase() + heard.slice(1)).slice(0, MAX);
    setQuestion(text);
    if (final && text.trim() && !busy && waitSeconds <= 0) ask(text.trim(), { spoken: true });
  });

  async function ask(text, { spoken = false } = {}) {
    setBusy(true);
    setError('');
    try {
      const { answer, grounded, source } = await api(`/matches/${matchId}/ask`, { method: 'POST', token, body: { question: text } });
      setAnswers((list) => [{ id: Date.now(), question: text, answer, grounded, source }, ...list].slice(0, 5));
      setQuestion('');
      if (spoken) speak(answer);
    } catch (err) {
      if (err.status === 429) setWaitSeconds(Math.max(1, Math.ceil((err.data?.retryAfterMs ?? 30_000) / 1000)));
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const blocked = busy || waitSeconds > 0;
  return (
    <div className="ask">
      <form
        className={voice.supported ? 'chat-form has-voice' : 'chat-form'}
        onSubmit={(event) => {
          event.preventDefault();
          ask(question.trim());
        }}
      >
        <label className="sr-only" htmlFor="ask-input">Your question</label>
        <input
          id="ask-input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={MAX}
          placeholder={voice.listening ? 'Listening…' : 'Ask about this match…'}
          autoComplete="off"
          aria-describedby="ask-help"
        />
        {voice.supported && (
          <button
            type="button"
            className={voice.listening ? 'mic listening' : 'mic'}
            aria-pressed={voice.listening}
            disabled={blocked && !voice.listening}
            onClick={voice.listening ? voice.stop : voice.start}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
              <path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span className="sr-only">{voice.listening ? 'Stop listening' : 'Ask by voice'}</span>
          </button>
        )}
        <button disabled={blocked || question.trim() === ''}>{busy ? 'Thinking…' : waitSeconds > 0 ? `Wait ${waitSeconds}s` : 'Ask'}</button>
        <p id="ask-help" className={error ? 'error chat-help' : 'quiet-text chat-help'} role={error ? 'alert' : undefined}>
          {error || voice.error || (voice.listening ? 'Listening… ask your question, then pause.' : `Answers use this match’s live data only. ${token ? '3 questions every 30 seconds' : '6 questions a minute'}.`)}
        </p>
      </form>
      {answers.length === 0 && (
        <ul className="ask-ideas" aria-label="Try asking">
          {IDEAS.map((idea) => (
            <li key={idea}>
              <button type="button" disabled={blocked} onClick={() => ask(idea)}>{idea}</button>
            </li>
          ))}
        </ul>
      )}
      <ol className="answers" aria-live="polite" aria-busy={busy}>
        {answers.map((item) => (
          <li key={item.id} className={item.grounded ? undefined : 'refused'}>
            <p className="answer-q">{item.question}</p>
            <p className="answer-a">
              {item.answer}
              {item.grounded && (
                item.source === 'ai'
                  ? <span className="ai-tag" title="Written by AI from this match’s data">AI</span>
                  : <span className="ai-tag data-tag" title="Worked out exactly from the scorecard">From the data</span>
              )}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}
