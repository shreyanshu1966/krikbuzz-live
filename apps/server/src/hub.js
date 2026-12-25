import { sinceSchema } from '@krikbuzz/shared';
import { ballRange, getBallsSince, getCommentaryAfter, getMessagesAfter, lastCommentaryId, lastMessageId } from '@krikbuzz/store';
import { WebSocket, WebSocketServer } from 'ws';

// Sends every new ball, and every chat message, to every fan watching, over WebSockets.
//
// Postgres is the only source of truth. The hub never trusts a message for the ball itself:
// a nudge (from Redis or from this server's own simulate route) only says "go and look".
// It then reads every ball after the last one it sent and passes them on in seq order.
// A timer looks twice a second as well, so a lost nudge or a Redis outage adds at most half a second.
//
// A fan who reconnects sends ?since=<the last seq they have>. They get the missed balls,
// from the database and then from the hub's recent list, before any live ball, so they
// see every ball once and in order.
//
// Chat and commentary lines work the same way by id, but without replay: a fan opening the
// page loads the latest of each over HTTP, and the app drops any it gets twice.

const RECENT = 300; // balls kept in memory per match, about 12 minutes of play
const PAGE = 500; // most balls read from the database at once

export function createHub({ db, log, pollMs = 500, pingMs = 20000, maxBufferedBytes = 1_000_000 }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const rooms = new Map(); // matchId -> room, one per match that has had a fan
  const opening = new Map(); // matchId -> promise, so two fans arriving together share one lookup

  // A room holds the fans of one match and the last balls sent to them.
  // Rooms are only made for matches that exist, so there are never more rooms than matches.
  function getRoom(matchId) {
    if (rooms.has(matchId)) return rooms.get(matchId);
    if (!opening.has(matchId)) {
      const lookup = Promise.all([
        db.query('SELECT last_seq FROM matches WHERE id = $1', [matchId]),
        lastMessageId(db, matchId),
        lastCommentaryId(db, matchId),
      ])
        .then(([{ rows }, lastChatId, lastLineId]) => {
          if (!rows[0]) return null;
          const room = { matchId, lastSeq: rows[0].last_seq, lastChatId, lastLineId, recent: [], fans: new Set(), busy: false, again: false };
          rooms.set(matchId, room);
          return room;
        })
        .finally(() => opening.delete(matchId));
      opening.set(matchId, lookup);
    }
    return opening.get(matchId);
  }

  // Reads balls after room.lastSeq (and chat after room.lastChatId) and sends them. Runs once at a time per match:
  // a nudge that arrives while it is busy makes it go round once more.
  async function catchUp(room) {
    if (room.busy) {
      room.again = true;
      return;
    }
    room.busy = true;
    try {
      do {
        room.again = false;
        const balls = await getBallsSince(db, room.matchId, room.lastSeq, PAGE);
        for (const ball of balls) deliver(room, ball);
        const messages = await getMessagesAfter(db, room.matchId, room.lastChatId, PAGE);
        for (const message of messages) deliverChat(room, message);
        const lines = await getCommentaryAfter(db, room.matchId, room.lastLineId, PAGE);
        for (const line of lines) deliverLine(room, line);
        if (balls.length === PAGE || messages.length === PAGE || lines.length === PAGE) room.again = true;
      } while (room.again);
    } catch (error) {
      log.warn({ err: error, matchId: room.matchId }, 'Could not read new balls, will try again');
    } finally {
      room.busy = false;
    }
  }

  function deliver(room, ball) {
    room.lastSeq = ball.seq;
    room.recent.push(ball);
    if (room.recent.length > RECENT) room.recent.shift();
    const data = JSON.stringify(ball); // once per ball, not once per fan
    for (const fan of room.fans) {
      if (fan.ready && ball.seq > fan.sentSeq) {
        send(fan, data);
        fan.sentSeq = ball.seq;
      }
    }
  }

  // Blocked messages move the cursor on but are never sent.
  function deliverChat(room, { status, ...message }) {
    room.lastChatId = message.id;
    if (status !== 'shown') return;
    const data = JSON.stringify(message);
    for (const fan of room.fans) send(fan, data);
  }

  // A line can be saved before or after its ball is sent; the app keeps lines by seq either way.
  function deliverLine(room, { id, ...line }) {
    room.lastLineId = id;
    const data = JSON.stringify(line);
    for (const fan of room.fans) if (fan.ready) send(fan, data);
  }

  function send(fan, data) {
    const { ws } = fan;
    if (ws.readyState !== WebSocket.OPEN) return;
    // A fan whose connection can't keep up would fill the server's memory. Drop them;
    // their app reconnects and gets what it missed.
    if (ws.bufferedAmount > maxBufferedBytes) {
      ws.terminate();
      return;
    }
    ws.send(data);
  }

  async function join(ws, matchId, since) {
    const room = await getRoom(matchId);
    if (ws.readyState !== WebSocket.OPEN) return;
    if (!room) {
      ws.send(JSON.stringify({ type: 'error', error: 'Match not found' }));
      ws.close(4004, 'Match not found');
      return;
    }

    // Without "since" the fan wants live balls only.
    const fan = { ws, sentSeq: since ?? room.lastSeq, ready: false };
    room.fans.add(fan);
    ws.on('close', () => room.fans.delete(fan));
    // If some of the balls this fan missed are older than the replay window, say so: the
    // fan gets every ball that is still kept, and truncated tells it to reload the match.
    // Only looked up when the recent balls in memory don't already cover the gap.
    const hello = { type: 'hello', matchId, lastSeq: room.lastSeq };
    if (since !== null && since < room.lastSeq && !(room.recent[0]?.seq <= since + 1)) {
      const { oldestSeq } = await ballRange(db, matchId);
      if (ws.readyState !== WebSocket.OPEN) return;
      Object.assign(hello, { oldestSeq, truncated: since + 1 < oldestSeq });
    }
    send(fan, JSON.stringify(hello));

    // While we read missed balls, new ones only go into room.recent (fan.ready is false).
    while (!fan.ready) {
      const oldest = room.recent[0];
      const recentCoversGap = fan.sentSeq >= room.lastSeq || (oldest && oldest.seq <= fan.sentSeq + 1);
      if (recentCoversGap) {
        // No await from here to "ready", so no ball can arrive in between.
        for (const ball of room.recent) {
          if (ball.seq > fan.sentSeq) {
            send(fan, JSON.stringify(ball));
            fan.sentSeq = ball.seq;
          }
        }
        fan.ready = true;
        break;
      }
      const balls = await getBallsSince(db, matchId, fan.sentSeq, PAGE);
      if (ws.readyState !== WebSocket.OPEN) return;
      for (const ball of balls) {
        send(fan, JSON.stringify(ball));
        fan.sentSeq = ball.seq;
      }
      if (balls.length === 0) fan.ready = true; // nothing more to read
    }
  }

  function reject(socket, status, text) {
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }

  // Called for every HTTP upgrade request the server gets.
  function handleUpgrade(request, socket, head) {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname !== '/ws') return reject(socket, 404, 'Not Found');
    const matchId = url.searchParams.get('matchId');
    const sinceText = url.searchParams.get('since');
    const since = sinceText === null || sinceText === '' ? { success: true, data: null } : sinceSchema.safeParse(sinceText);
    if (!matchId || matchId.length > 64 || !since.success) return reject(socket, 400, 'Bad Request');

    wss.handleUpgrade(request, socket, head, (ws) => {
      ws.isAlive = true;
      ws.on('pong', () => {
        ws.isAlive = true;
      });
      ws.on('error', () => ws.terminate());
      join(ws, matchId, since.data).catch((error) => {
        log.warn({ err: error, matchId }, 'Could not start a live connection');
        ws.close(1011, 'Try again'); // the app reconnects by itself
      });
    });
  }

  // A connection can die without a goodbye (a phone going into a tunnel). Ping everyone;
  // anyone who did not answer the last ping is gone.
  const pinger = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, pingMs);

  const poller = setInterval(() => {
    for (const room of rooms.values()) catchUp(room);
  }, pollMs);

  return {
    handleUpgrade,
    nudge(matchId) {
      const room = rooms.get(matchId);
      if (room) catchUp(room);
    },
    stats() {
      return { fans: wss.clients.size, matches: rooms.size };
    },
    // 1012 means "restarting": the app reconnects, and Caddy sends it to the other server.
    close() {
      clearInterval(pinger);
      clearInterval(poller);
      for (const ws of wss.clients) ws.close(1012, 'Server restarting');
      wss.close();
    },
  };
}
