const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

// Says why the score may be old: no network, or the server can't be reached.
// savedAt is set when the score on screen was saved earlier in this browser.
export function OfflineBanner({ online, live, savedAt }) {
  if (online && (live || !savedAt)) return null;
  const when = savedAt ? ` from ${time.format(new Date(savedAt))}` : '';
  return (
    <p className="offline" role="status">
      <strong>{online ? 'Can’t reach the live match.' : 'You’re offline.'}</strong>{' '}
      {savedAt ? `This is the score${when}. ` : 'The score below may be behind. '}
      It updates by itself when you’re back.
    </p>
  );
}
