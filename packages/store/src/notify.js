import { createClient } from 'redis';

// Tells every API server "match X has a new ball". The ball itself stays in Postgres:
// the message is only a nudge, so a lost message costs at most one poll interval (see hub.js).
// Without a Redis URL every function here does nothing, and servers find new balls by polling.
const CHANNEL = 'krikbuzz:balls';

export function createNotifier(redisUrl, log = console) {
  if (!redisUrl) {
    return { publish: async () => {}, subscribe: async () => {}, close: async () => {} };
  }

  // Fail fast while Redis is down instead of queueing: polling covers the gap.
  // Retry every few seconds, for ever.
  const options = {
    url: redisUrl,
    disableOfflineQueue: true,
    socket: { reconnectStrategy: (retries) => Math.min(250 * 2 ** retries, 5000) },
  };
  const publisher = watch(createClient(options), 'Redis', log);
  let subscriber = null;
  publisher.connect().catch(() => {});

  return {
    async publish(matchId, seq) {
      if (!publisher.isReady) return;
      await publisher.publish(CHANNEL, JSON.stringify({ matchId, seq })).catch(() => {});
    },

    // The client subscribes again by itself after a reconnect.
    async subscribe(onBall) {
      subscriber = watch(publisher.duplicate(), 'Redis subscriber', log);
      subscriber.connect()
        .then(() => subscriber.subscribe(CHANNEL, (message) => {
          try {
            const { matchId, seq } = JSON.parse(message);
            if (typeof matchId === 'string') onBall(matchId, seq);
          } catch {
            // Ignore a message we can't read.
          }
        }))
        .catch(() => {});
    },

    async close() {
      for (const client of [publisher, subscriber]) {
        if (client?.isReady) await client.close().catch(() => client.destroy());
        else if (client?.isOpen) client.destroy();
      }
    },
  };
}

// Logs once when the connection drops and once when it is back, not on every retry.
function watch(client, name, log) {
  let down = false;
  client.on('error', (error) => {
    if (down) return;
    down = true;
    log.warn?.(`${name} unavailable, falling back to polling: ${error.message}`);
  });
  client.on('ready', () => {
    if (down) log.info?.(`${name} connected again`);
    down = false;
  });
  return client;
}
