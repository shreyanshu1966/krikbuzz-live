import { createAi } from '@krikbuzz/ai';
import { createNotifier, createPool, takeAiCall } from '@krikbuzz/store';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const db = createPool(config.databaseUrl);
const notifier = createNotifier(config.redisUrl);
// Without an AI key, ai is null: chat uses the word lists only and "Ask" answers from the data only.
const ai = createAi({ allowCall: (kind) => takeAiCall(db, kind, config.aiCallsPerDay[kind] ?? 0) });
const app = buildApp({ db, config, logger: true, notifier, ai });
app.log.info(ai ? `AI on: ${ai.provider}, ${ai.model} (Ask), ${ai.fastModel} (chat checks)` : 'AI off: no OPENROUTER_API_KEY or ANTHROPIC_API_KEY');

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
