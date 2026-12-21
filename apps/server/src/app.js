import Fastify from 'fastify';

// Builds the server without starting it, so tests can call it directly.
export function buildApp({ logger = false } = {}) {
  const app = Fastify({ logger, bodyLimit: 16 * 1024 });

  app.setErrorHandler((error, request, reply) => {
    if (error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    // Log the details, but don't show them to the user.
    request.log.error(error);
    return reply.code(500).send({ error: 'Something went wrong' });
  });
  app.setNotFoundHandler((request, reply) => reply.code(404).send({ error: 'Not found' }));

  app.get('/api/health', async () => ({ status: 'ok' }));
  return app;
}
