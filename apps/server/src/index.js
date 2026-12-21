import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = buildApp({ logger: true });

await app.listen({ port: config.port, host: '0.0.0.0' });

// Docker sends SIGTERM on a deploy: finish open requests, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await app.close();
    process.exit(0);
  });
}
