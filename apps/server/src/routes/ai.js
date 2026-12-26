import { AiUnavailable, buildFacts } from '@krikbuzz/ai';
import { askSchema } from '@krikbuzz/shared';
import { getRecentCommentary, getSummaries, loadMatch, reserveSlot } from '@krikbuzz/store';
import { optionalUser } from '../auth.js';

// How often "Ask the match" may be used. Anyone can ask; logged-in fans are counted by account,
// everyone else by IP address (several people can share one, so it allows a little more).
export const ASK_LIMITS = {
  fan: { limit: 3, windowSeconds: 30, text: 'You can ask 3 questions every 30 seconds' },
  guest: { limit: 6, windowSeconds: 60, text: 'You can ask 6 questions a minute from here' },
};

// Commentary lines and "Ask the match".
export async function aiRoutes(app, { db, config, ai }) {
  const user = optionalUser(db, config.jwtSecret);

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

    const rule = request.user ? ASK_LIMITS.fan : ASK_LIMITS.guest;
    const key = request.user ? `user:${request.user.id}` : `ip:${request.ip}`;
    const slot = await reserveSlot(db, key, { kind: 'ask', ...rule });
    if (!slot.ok) {
      reply.header('Retry-After', Math.max(1, Math.ceil(slot.retryAfterMs / 1000)));
      return reply.code(429).send({ error: rule.text, retryAfterMs: slot.retryAfterMs });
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
