import { createMatch, replay } from '@krikbuzz/engine';
import { toBall } from './matches.js';

// One commentary line per ball, kept apart from the balls themselves: a ball is sent to fans
// the moment it is saved, and its line follows when it is ready. Nothing waits for the AI.

function toLine(row) {
  return { type: 'commentary', id: Number(row.id), seq: row.seq, text: row.text, source: row.source };
}

// Recent balls that have no line yet, oldest first.
export async function ballsWithoutCommentary(db, matchId, { lookback = 40 } = {}) {
  const { rows } = await db.query(
    `SELECT b.* FROM balls b
     LEFT JOIN commentary c ON c.match_id = b.match_id AND c.seq = b.seq
     WHERE b.match_id = $1 AND c.id IS NULL
       AND b.seq > (SELECT last_seq FROM matches WHERE id = $1) - $2
     ORDER BY b.seq`,
    [matchId, lookback],
  );
  // slot is kept out of toBall (fans don't need it) but the commentator looks lines up by it.
  return rows.map((row) => ({ ...toBall(row), slot: row.slot }));
}

// The line written ahead for a slot, or null. fingerprint must match the ball now in the slot.
export async function getBankLine(db, slot, fingerprint) {
  if (!slot) return null;
  const { rows } = await db.query('SELECT text FROM commentary_bank WHERE slot = $1 AND fingerprint = $2', [slot, fingerprint]);
  return rows[0]?.text ?? null;
}

// Saves lines written ahead. A slot keeps its first line; rerunning the script only fills gaps.
export async function saveBankLines(db, lines) {
  if (lines.length === 0) return 0;
  const { rowCount } = await db.query(
    `INSERT INTO commentary_bank (slot, fingerprint, text, model)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])
     ON CONFLICT (slot) DO NOTHING`,
    [lines.map((l) => l.slot), lines.map((l) => l.fingerprint), lines.map((l) => l.text), lines.map((l) => l.model)],
  );
  return rowCount;
}

// The slots that already have a line, with the ball each was written for.
export async function bankFingerprints(db) {
  const { rows } = await db.query('SELECT slot, fingerprint FROM commentary_bank');
  return new Map(rows.map((row) => [row.slot, row.fingerprint]));
}

// The score just after one ball, and the balls of that match up to it, for the AI's facts.
export async function scoreAfterBall(db, ball) {
  const { rows: [match] } = await db.query('SELECT team_a, team_b FROM matches WHERE id = $1', [ball.matchId]);
  const { rows } = await db.query(
    'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 AND seq <= $3 ORDER BY seq',
    [ball.matchId, ball.cycle, ball.seq],
  );
  const balls = rows.map(toBall);
  return { score: replay(createMatch({ teamA: match.team_a, teamB: match.team_b, cycle: ball.cycle }), balls), balls };
}

// Saves a line unless the ball already has one. Returns the line, or null if it had one.
// The per-match lock makes saves take turns, so ids appear in commit order (as with chat).
export async function saveCommentary(db, { matchId, seq, text, source }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('commentary-match:' || $1, 0))", [matchId]);
    const { rows } = await client.query(
      `INSERT INTO commentary (match_id, seq, text, source) VALUES ($1, $2, $3, $4)
       ON CONFLICT (match_id, seq) DO NOTHING RETURNING *`,
      [matchId, seq, text, source],
    );
    await client.query('COMMIT');
    return rows[0] ? toLine(rows[0]) : null;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Lines saved after an id, for the live hub.
export async function getCommentaryAfter(db, matchId, afterId, limit = 200) {
  const { rows } = await db.query(
    'SELECT * FROM commentary WHERE match_id = $1 AND id > $2 ORDER BY id LIMIT $3',
    [matchId, afterId, limit],
  );
  return rows.map(toLine);
}

// The lines for the latest balls, in ball order, for a fan opening the page.
export async function getRecentCommentary(db, matchId, { limit = 120 } = {}) {
  const { rows } = await db.query(
    'SELECT * FROM (SELECT * FROM commentary WHERE match_id = $1 ORDER BY seq DESC LIMIT $2) latest ORDER BY seq',
    [matchId, limit],
  );
  return rows.map(toLine);
}

export async function lastCommentaryId(db, matchId) {
  const { rows } = await db.query('SELECT COALESCE(max(id), 0) AS id FROM commentary WHERE match_id = $1', [matchId]);
  return Number(rows[0].id);
}

// The daily spending cap. Counts one AI call of a kind and says whether it is allowed.
// One statement, so two servers can't both take the last call.
export async function takeAiCall(db, kind, limitPerDay) {
  if (!(limitPerDay > 0)) return false;
  const { rows } = await db.query(
    `INSERT INTO ai_usage (day, kind, calls) VALUES (current_date, $1, 1)
     ON CONFLICT (day, kind) DO UPDATE SET calls = ai_usage.calls + 1 WHERE ai_usage.calls < $2
     RETURNING calls`,
    [kind, limitPerDay],
  );
  return rows.length > 0;
}

// Innings summaries for one run (cycle) of a match, first innings first.
export async function getSummaries(db, matchId, cycle) {
  const { rows } = await db.query(
    'SELECT innings, text, highlights, source FROM innings_summaries WHERE match_id = $1 AND cycle = $2 ORDER BY innings',
    [matchId, cycle],
  );
  return rows;
}

// Saves a summary unless that innings has one. Returns true if it was saved.
export async function saveSummary(db, { matchId, cycle, innings, text, highlights, source }) {
  const { rowCount } = await db.query(
    `INSERT INTO innings_summaries (match_id, cycle, innings, text, highlights, source) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING`,
    [matchId, cycle, innings, text, JSON.stringify(highlights), source],
  );
  return rowCount === 1;
}
