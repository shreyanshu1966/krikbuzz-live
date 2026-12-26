import { applyBall, runsFromBall } from '@krikbuzz/engine';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { loadSnapshot, saveSnapshot } from './snapshot.js';

const FEED_SIZE = 60;
const MAX_REPLAY = 200; // missed more than this? Reloading the match is quicker than replaying
const CHAT_SIZE = 100;
const LINES_SIZE = 150;
const SAVE_EVERY_MS = 5000; // how often the match is saved for offline use

// Commentary lines by ball seq. A ball shows its plain line until its line arrives.
function addLines(lines, incoming) {
  if (incoming.length === 0) return lines;
  const next = new Map(lines);
  for (const line of incoming) next.set(line.seq, line);
  const seqs = [...next.keys()].sort((a, b) => a - b);
  for (const seq of seqs.slice(0, -LINES_SIZE)) next.delete(seq);
  return next;
}

// Adds one ball to what is on screen. Balls we already have are ignored.
function addBall(match, ball) {
  if (ball.seq <= match.lastSeq) return match;
  return {
    ...match,
    lastSeq: ball.seq,
    score: applyBall(match.score, ball),
    balls: [...match.balls, ball].slice(-FEED_SIZE),
  };
}

// Adds one replayed ball to the "while you were away" totals.
export function countMissed(totals, ball) {
  return {
    balls: totals.balls + 1,
    runs: totals.runs + runsFromBall(ball),
    wickets: totals.wickets + (ball.wicketType ? 1 : 0),
    fours: totals.fours + (ball.runsBat === 4 ? 1 : 0),
    sixes: totals.sixes + (ball.runsBat === 6 ? 1 : 0),
  };
}
const NOTHING_MISSED = { balls: 0, runs: 0, wickets: 0, fours: 0, sixes: 0 };

// Adds chat messages, dropping any we already have, oldest first.
function addChat(list, incoming) {
  const known = new Set(list.map((message) => message.id));
  const fresh = incoming.filter((message) => !known.has(message.id));
  if (fresh.length === 0) return list;
  return [...list, ...fresh].sort((a, b) => a.id - b.id).slice(-CHAT_SIZE);
}

function socketUrl(matchId, since) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

// Waits longer after each failure (about 0.5s, 1s, 2s… up to 10s), with some randomness,
// so thousands of fans don't all reconnect at the same moment after a restart.
function backoff(attempt) {
  return Math.min(10_000, (500 + Math.random() * 500) * 2 ** attempt);
}

// Loads a match, then keeps it up to date over a WebSocket.
//   1. Fetch the whole match once (score + recent balls) and note its lastSeq.
//   2. Open /ws?since=lastSeq. The server first sends every ball after that, then live balls.
//   3. If the connection drops, open it again with the newest lastSeq. Nothing is missed,
//      and a ball we already have is ignored by addBall.
// Chat rides on the same socket. After each (re)connect, messages sent while we were away are
// fetched over HTTP; addChat drops the ones that also came over the socket.
// Commentary lines work the same way, keyed by ball seq.
// If the first load fails, the last match saved in this browser is shown instead (savedAt
// says how old it is) until the server can be reached again.
// missed: after a reconnect, what the replayed balls added up to ("while you were away").
export function useMatch(matchId) {
  const [match, setMatch] = useState(null); // null until the first load works
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [chat, setChat] = useState(null); // null until loaded
  const [chatError, setChatError] = useState('');
  const [savedAt, setSavedAt] = useState(null); // set while showing a saved copy
  const chatRef = useRef([]); // the same list, for code outside React's render
  const [lines, setLines] = useState(() => new Map());
  const [missed, setMissed] = useState(null);

  const showChat = useCallback((incoming) => {
    chatRef.current = addChat(chatRef.current, incoming);
    setChat(chatRef.current);
  }, []);

  useEffect(() => {
    let stopped = false;
    let current = null;
    let socket = null;
    let timer = null;
    let attempt = 0;
    let reloadNext = false; // reload the whole match instead of replaying
    let connectedBefore = false; // a hello after this is a reconnect
    let catchUp = null; // { to, totals } while a reconnect replays missed balls
    chatRef.current = [];
    setLines(new Map());

    async function loadLines() {
      try {
        const { lines: loaded } = await api(`/matches/${matchId}/commentary`);
        if (!stopped) setLines((known) => addLines(known, loaded));
      } catch {
        // ignore: the plain lines still show
      }
    }

    // Chat is extra: if it fails to load, the score still works and we try again next connect.
    async function loadChat() {
      const since = chatRef.current.at(-1)?.id ?? 0;
      try {
        const { messages } = await api(`/matches/${matchId}/chat?since=${since}`);
        if (stopped) return;
        showChat(messages);
        setChatError('');
      } catch {
        if (!stopped) setChatError('Couldn’t load the chat. It will try again when the connection comes back.');
      }
    }

    let lastSave = 0;
    let showingSaved = false;
    function show(next, { saved = false } = {}) {
      if (next === current) return;
      current = next;
      setMatch(next);
      if (!saved && Date.now() - lastSave > SAVE_EVERY_MS) {
        lastSave = Date.now();
        saveSnapshot(matchId, next);
      }
    }

    function retry(step) {
      clearTimeout(timer);
      timer = setTimeout(step, backoff(attempt));
      attempt += 1;
    }

    async function load() {
      clearTimeout(timer); // onOnline can call this while a retry is waiting
      try {
        const loaded = await api(`/matches/${matchId}`);
        if (stopped) return;
        current = null; // a fresh copy replaces what we had
        lastSave = 0;
        showingSaved = false;
        show(loaded);
        setSavedAt(null);
        setError('');
        if (socket) {
          // Two loads overlapped. Keep one connection.
          const old = socket;
          socket = null;
          old.close();
        }
        connect();
      } catch (err) {
        if (stopped) return;
        setError(err.message);
        // Nothing on screen yet: show the copy saved last time, if there is one.
        const snapshot = current ? null : loadSnapshot(matchId);
        if (snapshot) {
          showingSaved = true;
          show(snapshot.match, { saved: true });
          setSavedAt(snapshot.savedAt);
        }
        retry(load);
      }
    }

    function connect() {
      socket = new WebSocket(socketUrl(matchId, current.lastSeq));
      const thisSocket = socket;

      thisSocket.onmessage = (event) => {
        if (stopped || thisSocket !== socket) return;
        const message = JSON.parse(event.data);
        if (message.type === 'hello') {
          attempt = 0;
          setLive(true);
          setError('');
          loadChat();
          loadLines();
          // The server is far ahead (we were away a long time), some missed balls are older than
          // what it keeps (truncated), or it is behind us (the match was reset): reload the match.
          const behind = message.lastSeq - current.lastSeq;
          if (message.truncated || behind > MAX_REPLAY || behind < 0) {
            reloadNext = true;
            thisSocket.close();
          } else if (connectedBefore && behind > 0) {
            catchUp = { to: message.lastSeq, totals: NOTHING_MISSED };
          }
          connectedBefore = true;
        } else if (message.type === 'chat') {
          showChat([message]);
        } else if (message.type === 'commentary') {
          setLines((known) => addLines(known, [message]));
        } else if (message.type === 'ball') {
          // The server sends balls in order, so a gap should never happen. If it does,
          // reconnecting asks for everything after the last ball we have.
          if (message.seq > current.lastSeq + 1) {
            thisSocket.close();
            return;
          }
          const isNew = message.seq > current.lastSeq;
          show(addBall(current, message));
          if (catchUp && isNew && message.seq <= catchUp.to) {
            catchUp.totals = countMissed(catchUp.totals, message);
            if (message.seq === catchUp.to) {
              setMissed({ ...catchUp.totals, at: Date.now() });
              catchUp = null;
            }
          }
        }
      };

      thisSocket.onclose = (event) => {
        if (stopped || thisSocket !== socket) return;
        socket = null;
        catchUp = null; // dropped mid-replay: the next hello starts a new count
        setLive(false);
        if (event.code === 4004) {
          setError('Match not found');
          return;
        }
        if (reloadNext) {
          reloadNext = false;
          load();
          return;
        }
        retry(connect);
      };
    }

    // The phone is back online: try now instead of waiting out the backoff.
    // While a saved copy is shown, the match itself still has to be loaded first.
    function onOnline() {
      if (socket) return;
      attempt = 0;
      clearTimeout(timer);
      if (loadedFromServer()) connect();
      else load();
    }
    const loadedFromServer = () => current !== null && !showingSaved;

    load();
    window.addEventListener('online', onOnline);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      socket?.close();
    };
  }, [matchId, showChat]);

  // Lets the screen show a fan's own message at once, before it comes back over the socket.
  return { match, error, live, chat, chatError, lines, savedAt, missed, addOwnMessage: (message) => showChat([message]) };
}
