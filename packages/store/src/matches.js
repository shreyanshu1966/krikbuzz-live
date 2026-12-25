import { applyBall, bucketFor, createMatch, finishedOver, nextBall, replay } from '@krikbuzz/engine';
import { settleOver } from './predictions.js';

// Reads and writes matches. Used by both the API server and the worker.

// Database columns are snake_case; the rest of the code uses camelCase.
export function toBall(row) {
  return {
    type: 'ball',
    seq: row.seq,
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ball_in_over,
    striker: row.striker,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runsBat: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    wicketType: row.wicket_type,
    playerOut: row.player_out,
    at: row.created_at,
  };
}

// A null limit means no limit (Postgres reads LIMIT NULL as LIMIT ALL).
export async function getBallsSince(db, matchId, since, limit = null) {
  const { rows } = await db.query(
    'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq LIMIT $3',
    [matchId, since, limit],
  );
  return rows.map(toBall);
}

// The replay window: the first and last ball still kept. Old balls are deleted (see
// deleteOldBalls), so a fan asking for balls from before oldestSeq can't get all of them.
export async function ballRange(db, matchId) {
  const { rows } = await db.query('SELECT min(seq) AS oldest, max(seq) AS last FROM balls WHERE match_id = $1', [matchId]);
  return { oldestSeq: rows[0].oldest ?? 0, lastSeq: rows[0].last ?? 0 };
}

// Works out the score by replaying the current cycle, which is about 250 balls at most.
// Returns null if there is no such match.
export async function loadMatch(db, matchId) {
  const { rows } = await db.query('SELECT * FROM matches WHERE id = $1', [matchId]);
  return rows[0] ? scoreFor(db, rows[0]) : null;
}

export async function scoreFor(db, match) {
  // The upper limit keeps the score and lastSeq in step if a ball is saved between the two queries.
  const { rows } = await db.query(
    'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 AND seq <= $3 ORDER BY seq',
    [match.id, match.cycle, match.last_seq],
  );
  const balls = rows.map(toBall);
  const start = createMatch({ teamA: match.team_a, teamB: match.team_b, cycle: match.cycle });
  return { id: match.id, status: match.status, lastSeq: match.last_seq, score: replay(start, balls), balls };
}

// Bowls and saves one ball. Because the score is rebuilt from the database every time,
// the worker can stop and restart at any moment and carry on from the right place.
export async function bowlBall(db, matchId) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // The row lock makes simultaneous callers wait their turn, so no seq is used twice.
    const { rows } = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
    if (!rows[0]) {
      await client.query('ROLLBACK');
      return null;
    }
    const { lastSeq, score } = await scoreFor(client, rows[0]);
    const ball = nextBall(score);
    const inserted = await client.query(
      `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, striker, non_striker,
                          bowler, runs_bat, extras, extra_type, wicket_type, player_out)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
      [matchId, lastSeq + 1, ball.cycle, ball.innings, ball.over, ball.ballInOver, ball.striker, ball.nonStriker,
        ball.bowler, ball.runsBat, ball.extras, ball.extraType, ball.wicketType, ball.playerOut],
    );
    await client.query('UPDATE matches SET last_seq = $2, cycle = $3 WHERE id = $1', [matchId, lastSeq + 1, ball.cycle]);
    const after = applyBall(score, ball);
    // Did this ball end an over? Then score the fans' predictions for it in the same transaction.
    const runs = finishedOver(after, ball);
    if (runs !== null) {
      await settleOver(client, { matchId, cycle: ball.cycle, innings: ball.innings, over: ball.over, runs, actual: bucketFor(runs) });
    }
    await client.query('COMMIT');
    return { ball: toBall(inserted.rows[0]), score: after };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Keeps the current cycle and the three before it, so the disk never fills up.
// Predictions for those old cycles go too.
export async function deleteOldBalls(db, matchId) {
  await db.query(
    'DELETE FROM predictions p USING matches m WHERE m.id = $1 AND p.match_id = m.id AND p.cycle < m.cycle - 3',
    [matchId],
  );
  const { rowCount } = await db.query(
    'DELETE FROM balls b USING matches m WHERE m.id = $1 AND b.match_id = m.id AND b.cycle < m.cycle - 3',
    [matchId],
  );
  await db.query(
    'DELETE FROM innings_summaries s USING matches m WHERE m.id = $1 AND s.match_id = m.id AND s.cycle < m.cycle - 3',
    [matchId],
  );
  // Commentary for balls that are gone.
  await db.query(
    'DELETE FROM commentary WHERE match_id = $1 AND seq < (SELECT COALESCE(min(seq), 0) FROM balls WHERE match_id = $1)',
    [matchId],
  );
  return rowCount;
}
