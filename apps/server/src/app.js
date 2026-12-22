import Fastify from 'fastify';
import { ZodError } from 'zod';
import { authRoutes } from './routes/auth.js';
import { matchRoutes } from './routes/matches.js';

// Builds the server without starting it, so tests can call it directly.
export function buildApp({ db, config, logger = false }) {
  const app = Fastify({ logger, bodyLimit: 16 * 1024 });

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
  app.register(matchRoutes, { db, config });
  return app;
}
