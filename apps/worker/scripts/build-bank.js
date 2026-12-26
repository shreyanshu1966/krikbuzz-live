// Writes the commentary bank: one AI line for every ball of every match in the seeded library.
//
//   node --env-file=.env apps/worker/scripts/build-bank.js            all library matches
//   node --env-file=.env apps/worker/scripts/build-bank.js --matches 2   just the next two
//   node --env-file=.env apps/worker/scripts/build-bank.js --dry-run     count, don't call
//
// Needs DATABASE_URL, SIM_SEED (and SIM_LIBRARY if not 100) and an AI key (OPENROUTER_API_KEY,
// or ANTHROPIC_API_KEY). Run it on
// the server, where the seed lives: the balls are worked out here from the seed, so the bank
// is never in the repo, and nobody can read the matches to come from it.
//
// Each line is written from that ball's data only and checked (numbers, events, names, see
// packages/ai) before it is saved, with the ball's fingerprint. A line that fails is asked for
// again on its own. Lines are saved as they come, so the script can be stopped and run again:
// it only fills the gaps. Matches coming up soonest are done first.
import { checkLine, createAi } from '@krikbuzz/ai';
import { applyBall, ballFingerprint, createMatch, nextSeededBall } from '@krikbuzz/engine';
import { bankFingerprints, createPool, saveBankLines, simulationFromEnv } from '@krikbuzz/store';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : Number(args[at + 1]);
};
const dryRun = args.includes('--dry-run');
const BATCH = 25; // balls per AI call
const AT_ONCE = 4; // calls in flight

const sim = simulationFromEnv();
if (!sim) throw new Error('Set SIM_SEED (the same one the worker and servers use)');
const ai = createAi();
if (!ai && !dryRun) throw new Error('Set OPENROUTER_API_KEY (or ANTHROPIC_API_KEY)');
const db = createPool(process.env.DATABASE_URL);

// Every ball of one library match, played out from the seed, with its slot.
function playLibraryMatch(index, teams) {
  const cycle = sim.library + index; // cycle % library === index, and the same team bats first
  let score = createMatch({ ...teams, cycle });
  const balls = [];
  while (!score.result) {
    const ball = nextSeededBall(score, sim);
    balls.push(ball);
    score = applyBall(score, ball);
  }
  return balls;
}

const { rows: [demo] } = await db.query("SELECT team_a, team_b, cycle FROM matches WHERE id = 'demo'");
if (!demo) throw new Error('No demo match: run the server once to set the database up');
const teams = { teamA: demo.team_a, teamB: demo.team_b };
const count = Math.min(option('matches', sim.library), sim.library);
const first = demo.cycle % sim.library;
const order = Array.from({ length: count }, (_, i) => (first + i) % sim.library);

const known = await bankFingerprints(db);
const todo = [];
let stale = [];
for (const index of order) {
  for (const ball of playLibraryMatch(index, teams)) {
    const fingerprint = ballFingerprint(ball);
    if (known.get(ball.slot) === fingerprint) continue;
    if (known.has(ball.slot)) stale.push(ball.slot); // written for another ball: seed or engine changed
    todo.push({ ball, fingerprint });
  }
}
console.log(`${count} library matches, ${todo.length} balls need a line (${stale.length} stale), in ${Math.ceil(todo.length / BATCH)} calls.`);
if (dryRun || todo.length === 0) {
  await db.end();
  process.exit(0);
}
if (stale.length) {
  await db.query('DELETE FROM commentary_bank WHERE slot = ANY($1)', [stale]);
  stale = [];
}

let saved = 0;
let retried = 0;
let failed = 0;
let calls = 0;
async function writeBatch(items) {
  let lines;
  try {
    calls += 1;
    lines = await ai.commentaryBatch(items.map((item) => item.ball));
  } catch (error) {
    console.warn(`A batch failed (${error.message}); trying its balls one by one.`);
    lines = items.map(() => null);
  }
  const rows = [];
  for (const [i, item] of items.entries()) {
    let text = lines[i];
    if (!text) {
      retried += 1;
      try {
        calls += 1;
        text = await ai.commentary(item.ball); // tries twice, telling the model what was wrong
      } catch {
        failed += 1; // this ball gets a live line when it is bowled, or the plain one
        continue;
      }
    }
    if (checkLine(text, item.ball)) continue; // belt and braces: never save a line that fails
    rows.push({ slot: item.ball.slot, fingerprint: item.fingerprint, text, model: `${ai.provider}:${ai.fastModel}` });
  }
  const added = await saveBankLines(db, rows); // not "saved += await ...": the four loops would race
  saved += added;
}

const batches = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
let next = 0;
let done = 0;
const started = Date.now();
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < batches.length) {
    const batch = batches[next];
    next += 1;
    await writeBatch(batch);
    done += 1;
    if (done % 20 === 0) console.log(`${saved} lines saved, ${done}/${batches.length} batches, ${Math.round((Date.now() - started) / 1000)}s`);
  }
}));
console.log(`Done: ${saved} lines saved, ${retried} asked for again, ${failed} left for live lines, ${calls} AI calls.`);
await db.end();
