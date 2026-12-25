import { AiUnavailable, buildFacts } from '@krikbuzz/ai';
import { askSchema } from '@krikbuzz/shared';
import { getRecentCommentary, getSummaries, loadMatch, reserveAttempt } from '@krikbuzz/store';
import { requireUser } from '../auth.js';

// Commentary lines and "Ask the match".
export async function aiRoutes(app, { db, config, ai }) {
  const user = requireUser(db, config.jwtSecret);

  // The lines for the latest balls. Live ones arrive over the WebSocket.
  app.get('/api/matches/:id/commentary', async (request, reply) => {
    const { rowCount } = await db.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id]);
    if (rowCount === 0) return reply.code(404).send({ error: 'Match not found' });
    return { lines: (await getRecentCommentary(db, request.params.id)).map(({ id, ...line }) => line) };
  });

  // Summaries of the innings finished so far in the match being played now.
  app.get('/api/matches/:id/summaries', async (request, reply) => {
    const { rows } = await db.query('SELECT cycle FROM matches WHERE id = $1', [request.params.id]);
    if (!rows[0]) return reply.code(404).send({ error: 'Match not found' });
    return { cycle: rows[0].cycle, summaries: await getSummaries(db, request.params.id, rows[0].cycle) };
  });

  // Answers from the live score only. The AI is given the facts the engine worked out and is
  // told to refuse anything they don't cover; any number it gives that isn't in them turns
  // the answer into the refusal (see packages/ai).
  app.post('/api/matches/:id/ask', { preHandler: user }, async (request, reply) => {
    const { question } = askSchema.parse(request.body ?? {});
    const match = await loadMatch(db, request.params.id);
    if (!match) return reply.code(404).send({ error: 'Match not found' });
    if (!ai) return reply.code(503).send({ error: 'Ask the match is switched off on this server' });

    // Counted before the (paid) AI call: 3 questions every 30 seconds per fan.
    const slot = await reserveAttempt(db, request.user.id, { kind: 'ask', limit: 3, windowSeconds: 30 });
    if (!slot.ok) {
      reply.header('Retry-After', Math.max(1, Math.ceil(slot.retryAfterMs / 1000)));
      return reply.code(429).send({ error: 'You can ask 3 questions every 30 seconds', retryAfterMs: slot.retryAfterMs });
    }

    try {
      const { answer, grounded } = await ai.ask(buildFacts(match.score, match.balls), question);
      return { answer, grounded, lastSeq: match.lastSeq };
    } catch (error) {
      if (error instanceof AiUnavailable) return reply.code(503).send({ error: 'Ask the match is resting for today. Try again tomorrow.' });
      request.log.warn({ err: error }, 'Ask the match failed');
      return reply.code(503).send({ error: 'We couldn’t answer just now. Please try again.' });
    }
  });
}
