import { BUCKETS, pointsFor, predictionClosed } from '@krikbuzz/engine';
import { scoreFor } from './matches.js';

function toPrediction(row) {
  return {
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    bucket: row.bucket,
    overRuns: row.over_runs,
    points: row.points,
    at: row.created_at,
  };
}

// Saves a prediction if its over has not started. Returns { prediction } or { error, message }.
export async function makePrediction(db, { matchId, userId, innings, over, bucket }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // FOR SHARE waits for a ball being saved (bowlBall holds FOR UPDATE) and makes the next ball
    // wait for us. So "has the over started?" can't change between the check and the insert.
    const { rows } = await client.query('SELECT * FROM matches WHERE id = $1 FOR SHARE', [matchId]);
    if (!rows[0]) {
      await client.query('ROLLBACK');
      return { error: 'not_found', message: 'Match not found' };
    }
    const { score } = await scoreFor(client, rows[0]);
    const closed = predictionClosed(score, innings, over);
    if (closed) {
      await client.query('ROLLBACK');
      return { error: 'closed', message: closed };
    }
    const inserted = await client.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (match_id, cycle, innings, over, user_id) DO NOTHING RETURNING *`,
      [matchId, userId, score.cycle, innings, over, bucket],
    );
    // A fan is on the all-time board from their first prediction, with 0 points until it is scored.
    if (inserted.rows[0]) {
      await client.query('INSERT INTO fan_totals (match_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [matchId, userId]);
    }
    await client.query('COMMIT');
    if (!inserted.rows[0]) return { error: 'duplicate', message: 'You have already predicted this over' };
    return { prediction: toPrediction(inserted.rows[0]) };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Scores every prediction for an over that has just ended. Called by bowlBall inside its
// transaction, so the ball and the points are saved together or not at all.
export async function settleOver(client, { matchId, cycle, innings, over, runs, actual }) {
  // The points for each bucket come from pointsFor, so the rule lives in one place.
  const points = BUCKETS.map((bucket) => pointsFor(bucket, actual));
  // The points are added to each fan's all-time total in the same statement.
  await client.query(
    `WITH scored AS (
       UPDATE predictions p SET over_runs = $5, points = v.points
       FROM (VALUES ('0-5', $6::smallint), ('6-10', $7::smallint), ('11+', $8::smallint)) AS v (bucket, points)
       WHERE p.bucket = v.bucket AND p.match_id = $1 AND p.cycle = $2 AND p.innings = $3 AND p.over = $4
         AND p.points IS NULL
       RETURNING p.user_id, p.points
     )
     INSERT INTO fan_totals (match_id, user_id, points, exact, settled)
     SELECT $1, user_id, sum(points), count(*) FILTER (WHERE points = 10), count(*) FROM scored GROUP BY user_id
     ON CONFLICT (match_id, user_id) DO UPDATE SET points = fan_totals.points + EXCLUDED.points,
       exact = fan_totals.exact + EXCLUDED.exact, settled = fan_totals.settled + EXCLUDED.settled`,
    [matchId, cycle, innings, over, runs, ...points],
  );
}

export async function getMyPredictions(db, matchId, userId) {
  const { rows } = await db.query(
    `SELECT p.* FROM predictions p JOIN matches m ON m.id = p.match_id AND m.cycle = p.cycle
     WHERE p.match_id = $1 AND p.user_id = $2 ORDER BY p.innings DESC, p.over DESC`,
    [matchId, userId],
  );
  return rows.map(toPrediction);
}

// Points in the current run of the match. Ties share a rank; more exact hits wins a tie.
const RANKED = `
  WITH ranked AS (
    SELECT u.id, u.name,
           COALESCE(sum(p.points), 0)::int AS points,
           (count(*) FILTER (WHERE p.points = 10))::int AS exact,
           count(p.points)::int AS settled,
           (RANK() OVER (ORDER BY COALESCE(sum(p.points), 0) DESC, count(*) FILTER (WHERE p.points = 10) DESC))::int AS rank
    FROM predictions p
    JOIN matches m ON m.id = p.match_id AND m.cycle = p.cycle
    JOIN users u ON u.id = p.user_id
    WHERE p.match_id = $1
    GROUP BY u.id, u.name
  )`;

// All-time: every run of the match added up. Never resets when a new run starts.
const RANKED_ALL = `
  WITH ranked AS (
    SELECT u.id, u.name, t.points, t.exact, t.settled,
           (RANK() OVER (ORDER BY t.points DESC, t.exact DESC))::int AS rank
    FROM fan_totals t JOIN users u ON u.id = t.user_id
    WHERE t.match_id = $1
  )`;

// scope 'all' (the default) or 'match' (the run being played now).
export async function getLeaderboard(db, matchId, { userId = null, limit = 20, scope = 'all' } = {}) {
  const ranked = scope === 'match' ? RANKED : RANKED_ALL;
  const top = await db.query(`${ranked} SELECT * FROM ranked ORDER BY rank, name LIMIT $2`, [matchId, limit]);
  const me = userId ? await db.query(`${ranked} SELECT * FROM ranked WHERE id = $2`, [matchId, userId]) : { rows: [] };
  // User ids stay on the server; "you" marks the fan's own row.
  const show = (row) => ({ rank: row.rank, name: row.name, points: row.points, exact: row.exact, settled: row.settled, you: row.id === userId });
  return { scope, leaders: top.rows.map(show), me: me.rows[0] ? show(me.rows[0]) : null };
}
