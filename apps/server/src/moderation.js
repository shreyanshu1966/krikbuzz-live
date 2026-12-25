import { AiUnavailable } from '@krikbuzz/ai';

// Decides whether a chat message may be shown. Returns { ok: true } or { ok: false, reason }.
//
// Cheap rules run first and catch the obvious cases without any cost. Anything that passes
// them goes to the AI check (`classify`) when one is given. If the AI check fails or is slow,
// the message is not shown unchecked: chat can wait, abuse can't be unsent.

const matches = (pattern) => (text) => pattern.test(text);

const RULES = [
  { check: matches(/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|in|xyz|ly|gg)\b)/i), reason: 'Links aren’t allowed in chat' },
  { check: matches(/[\w.+-]+@[\w-]+\.[\w.]+/), reason: 'Please don’t share email addresses in chat' },
  // Ten or more digits with four in a row is a phone number; "4 4 6 1 0 4 6 6 2 1" is a run of balls.
  { check: (text) => (text.match(/\d/g)?.length ?? 0) >= 10 && /\d{4}/.test(text), reason: 'Please don’t share phone numbers in chat' },
  { check: matches(/(.)\1{14,}/), reason: 'That looks like spam' },
  { check: matches(/\b(idiot|moron|scum|bastard|f+u+c+k+\w*|sh+i+t+\w*|b+i+t+c+h+\w*)\b/i), reason: 'Please keep it friendly' },
  // Long and all capitals.
  { check: (text) => text.replace(/[^A-Za-z]/g, '').length >= 15 && text === text.toUpperCase(), reason: 'Please don’t shout' },
];

export function createModerator({ classify = null, timeoutMs = 3000 } = {}) {
  return async function moderate(text) {
    const broken = RULES.find((rule) => rule.check(text));
    if (broken) return { ok: false, reason: broken.reason };
    if (!classify) return { ok: true };

    let timer;
    try {
      const verdict = await Promise.race([
        classify(text),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Moderation timed out')), timeoutMs);
        }),
      ]);
      return verdict.ok ? { ok: true } : { ok: false, reason: verdict.reason ?? 'Please keep it friendly' };
    } catch (error) {
      // Today's AI budget is used up: the rule checks above still ran, so let it through.
      if (error instanceof AiUnavailable) return { ok: true };
      // Not the fan's fault, so the route answers 503 (try again), not 422.
      return { ok: false, unavailable: true, reason: 'We couldn’t check that message just now. Please try again.' };
    } finally {
      clearTimeout(timer);
    }
  };
}
