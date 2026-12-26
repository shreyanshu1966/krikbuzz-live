import { simulationFromEnv } from '@krikbuzz/store';

// Reads settings from the environment and stops at once if a required one is missing.
function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export function loadConfig() {
  const jwtSecret = required('JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return {
    port: Number(process.env.PORT ?? 3000),
    databaseUrl: required('DATABASE_URL'),
    jwtSecret,
    redisUrl: process.env.REDIS_URL || null, // optional: without it servers poll for new balls
    pollMs: Number(process.env.POLL_MS ?? 500), // a safety net: one cheap query per match, not per fan
    trustProxy: process.env.TRUST_PROXY || false, // 'uniquelocal' behind Caddy in Docker (see app.js)
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || null, // optional: without it wicket alerts are off
    sim: simulationFromEnv(), // the seeded match library; must match the worker's
    // Daily caps on AI calls, so a flood of questions or messages can't run up the bill.
    aiCallsPerDay: {
      ask: Number(process.env.AI_ASK_PER_DAY ?? 500), // the bigger model: the costliest call
      moderation: Number(process.env.AI_CALLS_PER_DAY ?? 3000), // chat checks, on the fast model
    },
  };
}
