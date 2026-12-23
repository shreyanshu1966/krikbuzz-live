import { createNotifier, createPool } from '@krikbuzz/store';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const db = createPool(config.databaseUrl);
const notifier = createNotifier(config.redisUrl);
const app = buildApp({ db, config, logger: true, notifier });

await app.listen({ port: config.port, host: '0.0.0.0' });

// Docker sends SIGTERM on a deploy: finish open requests, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await app.close();
    await notifier.close();
    await db.end();
    process.exit(0);
  });
}
