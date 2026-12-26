import Fastify from 'fastify';
import { ZodError } from 'zod';
import { createHub } from './hub.js';
import { createModerator } from './moderation.js';
import { aiRoutes } from './routes/ai.js';
import { authRoutes } from './routes/auth.js';
import { chatRoutes } from './routes/chat.js';
import { matchRoutes } from './routes/matches.js';
import { playRoutes } from './routes/play.js';
import { pushRoutes } from './routes/push.js';

// Builds the server without starting it, so tests can call it directly.
// The notifier carries "something new" nudges between servers (Redis); tests can leave it out.
// ai is from createAi() in @krikbuzz/ai (OpenRouter or Anthropic), or null to run without AI.
// moderate decides whether a chat message may be shown (see moderation.js).
export function buildApp({
  db, config, logger = false, notifier = null, ai = null,
  moderate = createModerator({ classify: ai && ((text) => ai.classify(text)), timeoutMs: 6000 }),
}) {
  // Behind Caddy, the fan's address arrives in X-Forwarded-For. Only proxies on the private
  // network are trusted (TRUST_PROXY=uniquelocal): the address used is the one Caddy saw,
  // so a fan can't pretend to be someone else by sending the header themselves.
  const app = Fastify({ logger, bodyLimit: 16 * 1024, trustProxy: config.trustProxy ?? false });

  // Live balls go out over WebSockets on /ws, on the same port as the API.
  const hub = createHub({ db, log: app.log, pollMs: config.pollMs });
  app.server.on('upgrade', hub.handleUpgrade);
  notifier?.subscribe((matchId) => hub.nudge(matchId));
  app.decorate('hub', hub);
  app.addHook('preClose', async () => hub.close());

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      const field = issue.path.join('.');
      return reply.code(400).send({ error: field ? `${field}: ${issue.message}` : issue.message });
    }
    if (error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    // Log the details, but don't show them to the user.
    request.log.error(error);
    return reply.code(500).send({ error: 'Something went wrong' });
  });
  app.setNotFoundHandler((request, reply) => reply.code(404).send({ error: 'Not found' }));

  app.get('/api/health', async () => ({ status: 'ok' }));
  app.register(authRoutes, { db, config });
  app.register(matchRoutes, { db, config, hub, notifier });
  app.register(playRoutes, { db, config });
  app.register(chatRoutes, { db, config, hub, notifier, moderate });
  app.register(aiRoutes, { db, config, ai });
  app.register(pushRoutes, { db, config });
  return app;
}
