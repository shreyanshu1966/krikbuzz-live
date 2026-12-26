import { setTimeout as sleep } from 'node:timers/promises';
import { createAi } from '@krikbuzz/ai';
import { bowlBall, createNotifier, createPool, deleteOldBalls, deleteOldChat, simulationFromEnv, takeAiCall } from '@krikbuzz/store';
import webpush from 'web-push';
import { createCommentator } from './commentator.js';
import { createCrowd } from './crowd.js';
import { createPusher } from './pusher.js';
import { createSummarizer } from './summarizer.js';

// Keeps the demo match going for ever. Run only one worker, or balls will come too fast.
const MATCH_ID = 'demo';
const BALL_EVERY_MS = 2800; // the brief asks for at least one ball every 3 seconds
const CLEAN_EVERY_MS = 60 * 60 * 1000;

const db = createPool(process.env.DATABASE_URL);
// The seeded library of matches: each ball's commentary can then be written once, ahead of time.
const sim = simulationFromEnv();
// Tells the API servers a ball is saved, so they send it at once instead of at their next poll.
const notifier = createNotifier(process.env.REDIS_URL);
// Without an AI key, ai is null: balls get their bank line, or the plain line.
// Live lines are only for balls with no line in the bank. The cap is a safety net: one ball
// every 2.8 seconds is about 30,900 balls a day.
const commentaryPerDay = Number(process.env.AI_COMMENTARY_PER_DAY ?? 40000);
const ai = createAi({ allowCall: (kind) => takeAiCall(db, kind, commentaryPerDay) });
const commentator = createCommentator({ db, ai, notifier, matchId: MATCH_ID });
const commentatorTimer = setInterval(() => {
  commentator.tick().catch((error) => console.error('Commentary check failed:', error.message));
}, 400);
// Simulated fans keep the chat lively between real visitors (DEMO_FANS=off turns them off).
const crowd = process.env.DEMO_FANS === 'off' ? null : createCrowd({ db, notifier, matchId: MATCH_ID });
const crowdTimer = crowd && setInterval(() => crowd.tick(), 1000);
const summarizer = createSummarizer({ db, ai, notifier, matchId: MATCH_ID });
const summaryTimer = setInterval(() => {
  summarizer.tick().catch((error) => console.error('Summary check failed:', error.message));
}, 2000);
// Wicket alerts need the VAPID key pair (see .env.example). Without it they are off.
const vapid = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY;
if (vapid) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.test', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
// null, not '', without keys: pusher?.ball() must skip, or the clean-up after it never runs.
const pusher = vapid ? createPusher({ db, send: (subscription, payload, options) => webpush.sendNotification(subscription, payload, options), matchId: MATCH_ID }) : null;
let running = true;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    running = false;
  });
}

console.log(`Worker started: ${sim ? `seeded library of ${sim.library} matches` : 'random balls (no SIM_SEED)'}, live commentary by ${ai ? `${ai.provider} ${ai.fastModel}` : 'nobody (no AI key)'}, wicket alerts ${pusher ? 'on' : 'off (no VAPID keys)'}, demo fans ${crowd ? 'on' : 'off'}`);
let nextBallAt = Date.now();
let nextCleanAt = Date.now();

while (running) {
  try {
    const result = await bowlBall(db, MATCH_ID, sim);
    if (result) {
      await notifier.publish(MATCH_ID, result.ball.seq);
      pusher?.ball(result.ball, result.score); // not awaited: alerts never slow the feed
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
clearInterval(commentatorTimer);
clearInterval(summaryTimer);
clearInterval(crowdTimer);
while (commentator.busy() || summarizer.busy() || pusher?.busy()) await sleep(100); // let lines being written finish
await notifier.close();
await db.end();
