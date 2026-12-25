import { createAi } from '@krikbuzz/ai';
import { createNotifier, createPool, takeAiCall } from '@krikbuzz/store';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const db = createPool(config.databaseUrl);
const notifier = createNotifier(config.redisUrl);
// Without ANTHROPIC_API_KEY, ai is null: chat uses the rule checks only and "Ask" answers 503.
const ai = createAi({ allowCall: (kind) => takeAiCall(db, kind, config.aiCallsPerDay[kind] ?? 0) });
const app = buildApp({ db, config, logger: true, notifier, ai });
app.log.info(ai ? `AI on, model ${ai.model}` : 'AI off: no ANTHROPIC_API_KEY');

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
