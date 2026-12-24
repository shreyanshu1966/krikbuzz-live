import { setTimeout as sleep } from 'node:timers/promises';
import { bowlBall, createNotifier, createPool, deleteOldBalls, deleteOldChat } from '@krikbuzz/store';

// Keeps the demo match going for ever. Run only one worker, or balls will come too fast.
const MATCH_ID = 'demo';
const BALL_EVERY_MS = 2500; // the brief allows at most 3000
const CLEAN_EVERY_MS = 60 * 60 * 1000;

const db = createPool(process.env.DATABASE_URL);
// Tells the API servers a ball is saved, so they send it at once instead of at their next poll.
const notifier = createNotifier(process.env.REDIS_URL);
let running = true;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    running = false;
  });
}

console.log('Worker started');
let nextBallAt = Date.now();
let nextCleanAt = Date.now();

while (running) {
  try {
    const result = await bowlBall(db, MATCH_ID);
    if (result) {
      await notifier.publish(MATCH_ID, result.ball.seq);
    }
    if (Date.now() >= nextCleanAt) {
      nextCleanAt = Date.now() + CLEAN_EVERY_MS;
      console.log(`Deleted ${await deleteOldBalls(db, MATCH_ID)} old balls and ${await deleteOldChat(db)} old messages`);
    }
  } catch (error) {
    console.error('Could not bowl a ball, will try again:', error.message);
  }
  // Aim for fixed times, so slow queries don't add up. After a long stall, don't rush to catch up.
  nextBallAt = Math.max(nextBallAt + BALL_EVERY_MS, Date.now() + 500);
  await sleep(nextBallAt - Date.now());
}
await notifier.close();
await db.end();
