// Match chat. Messages are read by id, so ids must appear in the order they are saved;
// see saveMessage for how that is kept true.

function toMessage(row) {
  // demo is only present for the simulated fans (see ensureDemoFans), so a real message has the same shape as before.
  return { type: 'chat', id: Number(row.id), name: row.name, text: row.text, at: row.created_at, status: row.status, ...(row.demo && { demo: true }) };
}

// Counts an attempt against a fan's limit for one kind of action, before any (paid) AI work.
// Chat allows 5 in 10 seconds. Returns { ok: true } or { ok: false, retryAfterMs }.
export async function reserveAttempt(db, userId, { kind = 'chat', limit = 5, windowSeconds = 10 } = {}) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // One fan's attempts are counted one at a time, even across servers.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($2 || '-user:' || $1, 0))", [userId, kind]);
    const { rows } = await client.query(
      `SELECT count(*)::int AS used,
              EXTRACT(EPOCH FROM (min(created_at) + make_interval(secs => $2) - clock_timestamp())) AS wait
       FROM chat_attempts
       WHERE user_id = $1 AND kind = $3 AND created_at > clock_timestamp() - make_interval(secs => $2)`,
      [userId, windowSeconds, kind],
    );
    if (rows[0].used >= limit) {
      await client.query('ROLLBACK');
      return { ok: false, retryAfterMs: Math.max(0, Math.ceil(Number(rows[0].wait) * 1000)) };
    }
    await client.query('INSERT INTO chat_attempts (user_id, kind, created_at) VALUES ($1, $2, clock_timestamp())', [userId, kind]);
    await client.query('COMMIT');
    return { ok: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export const reserveChatAttempt = (db, userId) => reserveAttempt(db, userId, { kind: 'chat', limit: 5, windowSeconds: 10 });

// Saves a message (shown or blocked). The per-match lock makes saves take turns, so a
// message with a lower id is always committed first and readers going "id > last" miss nothing.
export async function saveMessage(db, { matchId, user, text, status, reason = null }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('chat-match:' || $1, 0))", [matchId]);
    const { rows } = await client.query(
      `INSERT INTO chat_messages (match_id, user_id, text, status, reason)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [matchId, user.id, text, status, reason],
    );
    await client.query('COMMIT');
    return toMessage({ ...rows[0], name: user.name, demo: user.demo });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Every message after an id, blocked ones included, for the live hub to step over.
export async function getMessagesAfter(db, matchId, afterId, limit = 200) {
  const { rows } = await db.query(
    `SELECT c.*, u.name, u.demo FROM chat_messages c JOIN users u ON u.id = c.user_id
     WHERE c.match_id = $1 AND c.id > $2 ORDER BY c.id LIMIT $3`,
    [matchId, afterId, limit],
  );
  return rows.map(toMessage);
}

// The latest shown messages, oldest first, for a fan opening the chat.
export async function getRecentMessages(db, matchId, { since = 0, limit = 50 } = {}) {
  const { rows } = await db.query(
    `SELECT * FROM (
       SELECT c.*, u.name, u.demo FROM chat_messages c JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1 AND c.id > $2 AND c.status = 'shown' ORDER BY c.id DESC LIMIT $3
     ) latest ORDER BY id`,
    [matchId, since, limit],
  );
  return rows.map(toMessage).map(({ status, ...message }) => message);
}

export async function lastMessageId(db, matchId) {
  const { rows } = await db.query('SELECT COALESCE(max(id), 0) AS id FROM chat_messages WHERE match_id = $1', [matchId]);
  return Number(rows[0].id);
}

// Old attempts are only needed for a minute at most; chat is kept for a week.
export async function deleteOldChat(db) {
  await db.query("DELETE FROM chat_attempts WHERE created_at < now() - interval '5 minutes'");
  await db.query("DELETE FROM login_failures WHERE created_at < now() - interval '1 hour'");
  await db.query("DELETE FROM rate_slots WHERE created_at < now() - interval '1 hour'");
  const { rowCount } = await db.query("DELETE FROM chat_messages WHERE created_at < now() - interval '7 days'");
  return rowCount;
}

// The simulated fans who chat during the demo match. Made once; later calls find the same ones.
// Their password hash is not a real hash, and the login route skips demo users, so nobody can
// sign in as one. Returns [{ id, name, demo: true }].
export async function ensureDemoFans(db, names) {
  for (const [index, name] of names.entries()) {
    await db.query(
      `INSERT INTO users (email, name, password_hash, demo) VALUES ($1, $2, '!', true)
       ON CONFLICT (email) DO NOTHING`,
      [`demo-fan-${index + 1}@demo.krikbuzz.invalid`, name],
    );
  }
  const { rows } = await db.query("SELECT id, name FROM users WHERE demo ORDER BY email");
  return rows.map((row) => ({ id: row.id, name: row.name, demo: true }));
}
