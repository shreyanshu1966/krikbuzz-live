import { oversText, runRate } from '@krikbuzz/engine';
import { simulateSchema, sinceSchema } from '@krikbuzz/shared';
import { ballRange, bowlBall, getBallsSince, loadMatch } from '@krikbuzz/store';
import { requireAdmin, requireUser } from '../auth.js';

const RECENT_BALLS = 60;

export async function matchRoutes(app, { db, config, hub, notifier }) {
  const user = requireUser(db, config.jwtSecret);
  const notFound = (reply) => reply.code(404).send({ error: 'Match not found' });

  app.get('/api/matches', async () => {
    const { rows } = await db.query('SELECT id FROM matches ORDER BY created_at, id');
    const matches = await Promise.all(rows.map((row) => loadMatch(db, row.id)));
    return { matches: matches.map(summary) };
  });

  // Everything a fan needs to draw the screen: the full score and the latest balls.
  app.get('/api/matches/:id', async (request, reply) => {
    const match = await loadMatch(db, request.params.id);
    if (!match) return notFound(reply);
    return { ...match, balls: match.balls.slice(-RECENT_BALLS) };
  });

  app.get('/api/matches/:id/balls', async (request, reply) => {
    const since = sinceSchema.parse(request.query.since);
    const { id } = request.params;
    const { rowCount } = await db.query('SELECT 1 FROM matches WHERE id = $1', [id]);
    if (rowCount === 0) return notFound(reply);
    // Balls are kept for the last few runs of the demo (about 40 minutes). oldestSeq says where
    // the kept balls start; truncated says some balls after "since" are gone, so a client
    // should load the match afresh instead of rebuilding it from these balls.
    const [balls, range] = await Promise.all([getBallsSince(db, id, since), ballRange(db, id)]);
    return { balls, oldestSeq: range.oldestSeq, lastSeq: range.lastSeq, truncated: since + 1 < range.oldestSeq };
  });

  app.post('/api/matches/:id/simulate', { preHandler: [user, requireAdmin] }, async (request, reply) => {
    const { balls: count } = simulateSchema.parse(request.body ?? {});
    const balls = [];
    for (let i = 0; i < count; i += 1) {
      const result = await bowlBall(db, request.params.id, config.sim);
      if (!result) return notFound(reply);
      balls.push(result.ball);
    }
    // Fans on this server get the balls now; the other servers hear about them through Redis.
    hub.nudge(request.params.id);
    await notifier?.publish(request.params.id, balls.at(-1).seq);
    return { balls };
  });
}

function summary({ id, status, lastSeq, score }) {
  const innings = score.innings.at(-1);
  return {
    id,
    teamA: score.teamA,
    teamB: score.teamB,
    status,
    lastSeq,
    cycle: score.cycle,
    innings: score.innings.length,
    battingTeam: innings.battingTeam,
    runs: innings.runs,
    wickets: innings.wickets,
    overs: oversText(innings.legalBalls),
    runRate: Number(runRate(innings.runs, innings.legalBalls).toFixed(2)),
    target: score.target,
    result: score.result,
  };
}
