import { chatSchema, chatSinceSchema } from '@krikbuzz/shared';
import { getRecentMessages, reserveChatAttempt, saveMessage } from '@krikbuzz/store';
import { requireUser } from '../auth.js';

// Match chat: 5 messages per 10 seconds per fan, and every message is moderated before it shows.
export async function chatRoutes(app, { db, config, hub, notifier, moderate }) {
  const user = requireUser(db, config.jwtSecret);
  const matchExists = async (id) => (await db.query('SELECT 1 FROM matches WHERE id = $1', [id])).rowCount > 0;

  app.get('/api/matches/:id/chat', async (request, reply) => {
    const since = chatSinceSchema.parse(request.query.since);
    if (!(await matchExists(request.params.id))) return reply.code(404).send({ error: 'Match not found' });
    return { messages: await getRecentMessages(db, request.params.id, { since }) };
  });

  app.post('/api/matches/:id/chat', { preHandler: user }, async (request, reply) => {
    const { text } = chatSchema.parse(request.body ?? {});
    const matchId = request.params.id;
    if (!(await matchExists(matchId))) return reply.code(404).send({ error: 'Match not found' });

    // The limit is checked first, so a flood never reaches the (paid) AI moderator.
    const slot = await reserveChatAttempt(db, request.user.id);
    if (!slot.ok) {
      reply.header('Retry-After', Math.max(1, Math.ceil(slot.retryAfterMs / 1000)));
      return reply.code(429).send({ error: 'Slow down: 5 messages every 10 seconds', retryAfterMs: slot.retryAfterMs });
    }

    const verdict = await moderate(text);
    if (verdict.unavailable) return reply.code(503).send({ error: verdict.reason });
    const message = await saveMessage(db, {
      matchId,
      user: request.user,
      text,
      status: verdict.ok ? 'shown' : 'blocked',
      reason: verdict.ok ? null : verdict.reason,
    });
    if (!verdict.ok) return reply.code(422).send({ error: verdict.reason });

    hub.nudge(matchId);
    await notifier?.publish(matchId);
    const { status, ...shown } = message;
    return reply.code(201).send({ message: shown });
  });
}
