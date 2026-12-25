import { useEffect, useState } from 'react';
import { api } from './api.js';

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

  async function ask(text) {
    setBusy(true);
    setError('');
    try {
      const { answer, grounded } = await api(`/matches/${matchId}/ask`, { method: 'POST', token, body: { question: text } });
      setAnswers((list) => [{ id: Date.now(), question: text, answer, grounded }, ...list].slice(0, 5));
      setQuestion('');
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
        className="chat-form"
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
          placeholder="Ask about this match…"
          autoComplete="off"
          aria-describedby="ask-help"
        />
        <button disabled={blocked || question.trim() === ''}>{busy ? 'Thinking…' : waitSeconds > 0 ? `Wait ${waitSeconds}s` : 'Ask'}</button>
        <p id="ask-help" className={error ? 'error chat-help' : 'quiet-text chat-help'} role={error ? 'alert' : undefined}>
          {error || (token ? 'Answers use this match’s live data only. 3 questions every 30 seconds.' : 'Log in to ask a question.')}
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
            <p className="answer-a">{item.answer}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
