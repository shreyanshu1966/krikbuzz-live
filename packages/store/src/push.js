// Who wants a push notification for a match. One row per browser (its endpoint).

const MAX_PER_FAN = 5; // a fan with more browsers than this keeps only the newest ones

export async function savePushSubscription(db, { matchId, userId, endpoint, keys }) {
  await db.query(
    `INSERT INTO push_subscriptions (endpoint, match_id, user_id, p256dh, auth) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET match_id = $2, user_id = $3, p256dh = $4, auth = $5, created_at = now()`,
    [endpoint, matchId, userId, keys.p256dh, keys.auth],
  );
  await db.query(
    `DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint NOT IN
       (SELECT endpoint FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${MAX_PER_FAN})`,
    [userId],
  );
}

// Only the fan who added a browser can remove it.
export async function deletePushSubscription(db, { userId, endpoint }) {
  const { rowCount } = await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, userId]);
  return rowCount > 0;
}

// Used when the push service says the browser has gone away (404 or 410).
export async function forgetPushEndpoint(db, endpoint) {
  await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
}

export async function getPushSubscriptions(db, matchId) {
  const { rows } = await db.query('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE match_id = $1', [matchId]);
  return rows.map((row) => ({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }));
}

export async function hasPushSubscription(db, { userId, endpoint }) {
  const { rowCount } = await db.query('SELECT 1 FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, userId]);
  return rowCount > 0;
}
