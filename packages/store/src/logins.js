// Slows down password guessing: after 10 wrong passwords for one email in 15 minutes,
// logins for that email wait until the oldest of those failures is 15 minutes old.
export const LOGIN_LIMIT = { failures: 10, windowSeconds: 15 * 60 };

// How long this email must wait, in ms; 0 means it may try now.
export async function loginWait(db, email) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS failures,
            EXTRACT(EPOCH FROM (min(created_at) + make_interval(secs => $2) - clock_timestamp())) AS wait
     FROM login_failures WHERE email = $1 AND created_at > clock_timestamp() - make_interval(secs => $2)`,
    [email, LOGIN_LIMIT.windowSeconds],
  );
  return rows[0].failures >= LOGIN_LIMIT.failures ? Math.max(1000, Math.ceil(Number(rows[0].wait) * 1000)) : 0;
}

export async function recordLoginFailure(db, email) {
  await db.query('INSERT INTO login_failures (email, created_at) VALUES ($1, clock_timestamp())', [email]);
}

// A right password clears the count, so the owner isn't kept waiting by old mistakes.
export async function clearLoginFailures(db, email) {
  await db.query('DELETE FROM login_failures WHERE email = $1', [email]);
}
