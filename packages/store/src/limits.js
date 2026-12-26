// A rate limit for any caller: a logged-in fan or, if not logged in, an IP address.
// Works like reserveAttempt in chat.js: counted one at a time per key, even across servers.
export async function reserveSlot(db, key, { kind, limit, windowSeconds }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1 || '-slot:' || $2, 0))", [kind, key]);
    const { rows } = await client.query(
      `SELECT count(*)::int AS used,
              EXTRACT(EPOCH FROM (min(created_at) + make_interval(secs => $3) - clock_timestamp())) AS wait
       FROM rate_slots WHERE kind = $1 AND key = $2 AND created_at > clock_timestamp() - make_interval(secs => $3)`,
      [kind, key, windowSeconds],
    );
    if (rows[0].used >= limit) {
      await client.query('ROLLBACK');
      return { ok: false, retryAfterMs: Math.max(1000, Math.ceil(Number(rows[0].wait) * 1000)) };
    }
    await client.query('INSERT INTO rate_slots (key, kind, created_at) VALUES ($1, $2, clock_timestamp())', [key, kind]);
    await client.query('COMMIT');
    return { ok: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteOldSlots(db) {
  await db.query("DELETE FROM rate_slots WHERE created_at < now() - interval '1 hour'");
}
