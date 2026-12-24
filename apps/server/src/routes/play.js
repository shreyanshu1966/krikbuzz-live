import { predictionSchema } from '@krikbuzz/shared';
import { getLeaderboard, getMyPredictions, makePrediction } from '@krikbuzz/store';
import { optionalUser, requireUser } from '../auth.js';

// Over predictions and the leaderboard.
const STATUS = { not_found: 404, closed: 409, duplicate: 409 };

export async function playRoutes(app, { db, config }) {
  const user = requireUser(db, config.jwtSecret);
  const maybeUser = optionalUser(db, config.jwtSecret);
  const matchExists = async (id) => (await db.query('SELECT 1 FROM matches WHERE id = $1', [id])).rowCount > 0;

  app.post('/api/matches/:id/predictions', { preHandler: user }, async (request, reply) => {
    const { innings, over, bucket } = predictionSchema.parse(request.body ?? {});
    const result = await makePrediction(db, { matchId: request.params.id, userId: request.user.id, innings, over, bucket });
    if (result.error) return reply.code(STATUS[result.error]).send({ error: result.message });
    return reply.code(201).send({ prediction: result.prediction });
  });

  // The logged-in fan's own predictions in the current run of the match.
  app.get('/api/matches/:id/predictions', { preHandler: user }, async (request, reply) => {
    if (!(await matchExists(request.params.id))) return reply.code(404).send({ error: 'Match not found' });
    return { predictions: await getMyPredictions(db, request.params.id, request.user.id) };
  });

  // Anyone can see it. With a token, "me" also shows the fan's own place.
  app.get('/api/matches/:id/leaderboard', { preHandler: maybeUser }, async (request, reply) => {
    if (!(await matchExists(request.params.id))) return reply.code(404).send({ error: 'Match not found' });
    // ?scope=match for the run being played now; all-time by default.
    const scope = request.query.scope === 'match' ? 'match' : 'all';
    return getLeaderboard(db, request.params.id, { userId: request.user?.id ?? null, scope });
  });
}
