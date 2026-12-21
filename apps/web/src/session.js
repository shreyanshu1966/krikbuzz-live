// Remembers the logged-in fan between visits. Private browsing may block storage.
const KEY = 'krikbuzz-session';

export function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    // The fan stays logged in until the page closes.
  }
}
