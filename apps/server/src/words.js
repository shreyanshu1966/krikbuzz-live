// The word lists behind chat moderation. They run before the AI, cost nothing, and still
// work with no AI key, so obvious abuse is blocked even when the AI is off or down.
//
// Words are compared whole, never as substrings, so "Scunthorpe", "cocktail" and "assess"
// pass, and so do cricket phrases such as "killed that ball" or "death overs".
// The text is cleaned first, so disguises like "sh1t", "@ss", "f u c k" and "fuuuck" are
// read as the word they hide.

// Romanised English and Hindi abuse, and slurs. Each word is checked as written and with
// doubled letters squeezed, so "asshole" and "fuuuck" are listed as "ashole" and "fuck".
// Slurs are listed as written, so that squeezing can't turn them into ordinary words
// ("nigger" squeezed is the country Niger).
const WORDS = new Set([
  // English
  'fuck', 'fck', 'fuk', 'fucker', 'motherfucker', 'shit', 'shity', 'bulshit', 'bitch', 'bastard', 'ashole', 'arsehole',
  'dick', 'dickhead', 'cunt', 'twat', 'wanker', 'prick', 'slut', 'whore', 'idiot', 'moron', 'scum', 'retard', 'retarded',
  'stfu', 'kys',
  // Slurs
  'nigger', 'niggers', 'nigga', 'niggas', 'fagot', 'fag', 'trany', 'chink', 'spic',
  // Hindi and Hinglish, romanised
  'madarchod', 'madharchod', 'maderchod', 'mc', 'bhenchod', 'behenchod', 'benchod', 'bhanchod', 'bsdk', 'bhosdi', 'bhosdike',
  'bhosdika', 'bhosda', 'chutiya', 'chutiye', 'chutia', 'chut', 'gandu', 'gand', 'gaand', 'lund', 'loda', 'lauda', 'lavda',
  'randi', 'randwa', 'harami', 'haramzada', 'haramkhor', 'kamina', 'kamine', 'kutiya', 'jhatu', 'tatti',
]);

// Abusive stems: any word that starts with one of these.
const STEMS = ['fuck', 'motherf', 'bulshit', 'bitch', 'madarch', 'bhench', 'behench', 'bhosd', 'chutiy'];
// Any word longer than six letters that ends in one of these: madarchod, matherchod, bhenchod.
// "chod" alone ("chod do", leave it) is fine.
const ENDINGS = ['chod', 'chood'];

// Abuse written with symbols in place of letters, read from the raw text: f**k, f*ck, sh*t.
const MASKED = /\b(f[\W_]{1,3}c?k|f[\W_]?u[\W_]?c[\W_]?k|sh[\W_]{1,2}t|b[\W_]{1,3}ch|c[\W_]{1,2}nt|c\*{2}t)(\w*)/i;

// Phrases, matched on the cleaned text.
const PHRASES = ['kill yourself', 'kill your self', 'go die', 'hope you die', 'die in a hole', 'i will kill you', 'teri maa ki', 'teri ma ki', 'maa ki chut', 'tere baap'];

// Devanagari abuse, matched anywhere in the raw text.
const DEVANAGARI = ['मादरचोद', 'भेनचोद', 'बहनचोद', 'चूतिया', 'चुतिया', 'गांडू', 'गाँडू', 'रंडी', 'भोसड़ी', 'भोसडी', 'हरामी', 'लौड़ा'];

// Look-alikes, used only inside a word that also has letters, so "4 runs" and "6!" stay numbers.
const LOOK_ALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '+': 't' };

const squeeze = (word) => word.replace(/(.)\1+/g, '$1');

// Lower case, accents off, look-alikes read as letters, spaced-out letters joined.
export function cleanText(text) {
  let clean = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  // "sh1t", "@ss", "b!tch": a look-alike followed by a letter becomes a letter. "Out!" and "a55" stay.
  clean = clean.replace(/[\p{L}0-9@$!|+]+/gu, (token) =>
    /\p{L}/u.test(token) && /[0-9@$!|+]/.test(token) && !/^\d+(st|nd|rd|th|s)$/.test(token)
      ? token.replace(/[0-9@$!|+]/g, (char, at) => (/\p{L}/u.test(token[at + 1] ?? '') ? LOOK_ALIKES[char] ?? char : char))
      : token,
  );
  // "f u c k", "f.u.c.k", "f-u-c-k": three or more single letters in a row are one word.
  clean = clean.replace(/\b(\p{L}[\s.\-_*]){2,}\p{L}\b/gu, (run) => run.replace(/[\s.\-_*]/g, ''));
  return clean;
}

// Returns true when the message is abuse the lists know.
export function hasAbuse(text) {
  if (DEVANAGARI.some((word) => text.includes(word))) return true;
  if (MASKED.test(text)) return true;
  const clean = cleanText(text);
  const words = clean.split(/[^\p{L}]+/u).filter(Boolean);
  for (const word of words) {
    const short = squeeze(word);
    if (WORDS.has(word) || WORDS.has(short)) return true;
    if (STEMS.some((stem) => short.startsWith(stem))) return true;
    if (short.length > 6 && ENDINGS.some((ending) => short.endsWith(ending))) return true;
  }
  const spaced = ` ${words.join(' ')} `;
  return PHRASES.some((phrase) => spaced.includes(` ${phrase} `));
}
