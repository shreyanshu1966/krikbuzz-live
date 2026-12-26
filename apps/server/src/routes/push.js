import { pushEndpointSchema, pushSubscriptionSchema } from '@krikbuzz/shared';
import { deletePushSubscription, hasPushSubscription, savePushSubscription } from '@krikbuzz/store';
import { requireUser } from '../auth.js';

// Wicket alerts. The browser subscribes with its push service and hands us the address;
// the worker sends to it when a wicket falls (apps/worker/src/pusher.js).
// A fan must be logged in, so nobody can fill the table without an account.
export async function pushRoutes(app, { db, config }) {
  const user = requireUser(db, config.jwtSecret);
  const matchExists = async (id) => (await db.query('SELECT 1 FROM matches WHERE id = $1', [id])).rowCount > 0;

  // The public half of the server's VAPID key pair. The browser needs it to subscribe.
  app.get('/api/push/key', async (request, reply) => {
    if (!config.vapidPublicKey) return reply.code(503).send({ error: 'Wicket alerts are off on this server' });
    return { publicKey: config.vapidPublicKey };
  });

  app.get('/api/matches/:id/push', { preHandler: user }, async (request) => {
    const { endpoint } = pushEndpointSchema.parse(request.query);
    return { subscribed: await hasPushSubscription(db, { userId: request.user.id, endpoint }) };
  });

  app.post('/api/matches/:id/push', { preHandler: user }, async (request, reply) => {
    if (!config.vapidPublicKey) return reply.code(503).send({ error: 'Wicket alerts are off on this server' });
    const subscription = pushSubscriptionSchema.parse(request.body ?? {});
    if (!(await matchExists(request.params.id))) return reply.code(404).send({ error: 'Match not found' });
    await savePushSubscription(db, { matchId: request.params.id, userId: request.user.id, ...subscription });
    return reply.code(201).send({ subscribed: true });
  });

  app.delete('/api/matches/:id/push', { preHandler: user }, async (request) => {
    const { endpoint } = pushEndpointSchema.parse(request.body ?? {});
    await deletePushSubscription(db, { userId: request.user.id, endpoint });
    return { subscribed: false };
  });
}
