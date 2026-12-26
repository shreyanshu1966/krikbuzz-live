// The last match seen, kept in the browser, so a fan who opens the page offline still sees
// the scorecard (with a note saying how old it is).
const key = (matchId) => `krikbuzz-match-${matchId}`;
const KEEP_BALLS = 30;

export function saveSnapshot(matchId, match) {
  try {
    const saved = { savedAt: Date.now(), match: { ...match, balls: match.balls.slice(-KEEP_BALLS) } };
    localStorage.setItem(key(matchId), JSON.stringify(saved));
  } catch {
    // storage full or blocked: nothing else depends on it
  }
}

// Returns { savedAt, match } or null.
export function loadSnapshot(matchId) {
  try {
    const saved = JSON.parse(localStorage.getItem(key(matchId)));
    return saved?.match?.score ? saved : null;
  } catch {
    return null;
  }
}
