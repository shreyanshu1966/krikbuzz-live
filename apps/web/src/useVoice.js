import { useEffect, useRef, useState } from 'react';

// Speech to text with the browser's own speech recognition (Chrome, Edge and Safari have it;
// Firefox does not, so supported is false there and the mic button is not shown).
// onText(text, final) gets the words as they are heard; final is true once the fan stops.
const Recognition = typeof window === 'undefined' ? null : window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;

const ERRORS = {
  'not-allowed': 'Microphone access is blocked. Allow it in your browser to ask by voice.',
  'service-not-allowed': 'Microphone access is blocked. Allow it in your browser to ask by voice.',
  'no-speech': 'Didn’t catch that. Tap the mic and try again.',
  'audio-capture': 'No microphone found.',
  network: 'Voice needs an internet connection.',
};

export function useVoice(onText) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const recognition = useRef(null);
  const latest = useRef(onText);
  latest.current = onText;

  useEffect(() => () => recognition.current?.abort(), []);

  function start() {
    if (!Recognition || listening) return;
    window.speechSynthesis?.cancel(); // stop reading the last answer
    const r = new Recognition();
    r.lang = navigator.language || 'en-IN';
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onresult = (event) => {
      const text = [...event.results].map((result) => result[0].transcript).join('');
      latest.current(text, event.results[event.results.length - 1].isFinal);
    };
    r.onerror = (event) => setError(ERRORS[event.error] ?? (event.error === 'aborted' ? '' : 'Voice didn’t work. Try typing instead.'));
    r.onend = () => setListening(false);
    recognition.current = r;
    setError('');
    setListening(true);
    r.start();
  }

  const stop = () => recognition.current?.stop();
  return { supported: Boolean(Recognition), listening, error, start, stop };
}

// Reads an answer aloud, for fans who asked by voice.
export function speak(text) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = navigator.language || 'en-IN';
  window.speechSynthesis.speak(utterance);
}
