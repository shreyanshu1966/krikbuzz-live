// Load test: many fans on one match, the same check the graders run.
//
//   node apps/server/scripts/loadtest.js --url https://your-site --fans 50 --seconds 60
//
// Every fan opens /ws with since = the match's lastSeq. Halfway through, some fans drop
// their connection, wait, and reconnect with since = the last ball they have.
// At the end every fan must hold every ball exactly once and in order, and each ball must
// have reached every fan within --limit ms of being saved.
//
// "Delay" compares the time a ball was saved (server clock) with when it arrived (this
// machine's clock), so it is only exact if both clocks agree. "Spread" (first fan to last
// fan for the same ball) uses this machine's clock alone.
import WebSocket from 'ws';

const args = Object.fromEntries(
  process.argv.slice(2).join(' ').split('--').filter(Boolean).map((pair) => pair.trim().split(/\s+/)),
);
const base = (args.url ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const matchId = args.match ?? 'demo';
const fanCount = Number(args.fans ?? 50);
const seconds = Number(args.seconds ?? 30);
const dropCount = Number(args.drop ?? Math.ceil(fanCount / 5));
const limitMs = Number(args.limit ?? 1000);
const wsBase = base.replace(/^http/, 'ws');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
}

function open(fan, since) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`);
    fan.ws = ws;
    let replayUpTo = 0; // balls up to the hello's lastSeq are missed balls, sent on purpose late
    ws.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'hello') replayUpTo = since > 0 && fan.dropped ? message.lastSeq : 0;
      if (message.type !== 'ball') return;
      fan.seqs.push(message.seq);
      const arrival = { at: Date.now(), savedAt: new Date(message.at).getTime() };
      if (message.seq <= replayUpTo) fan.replayed.set(message.seq, arrival);
      else fan.arrivals.set(message.seq, arrival);
    });
    ws.once('open', resolve);
    ws.once('error', reject);
  });
}

const response = await fetch(`${base}/api/matches/${matchId}`);
if (!response.ok) throw new Error(`Could not load the match: HTTP ${response.status}`);
const startSeq = (await response.json()).lastSeq;
console.log(`Match ${matchId} at seq ${startSeq}. Opening ${fanCount} connections to ${wsBase}/ws …`);

const fans = Array.from({ length: fanCount }, (_, id) => ({ id, seqs: [], arrivals: new Map(), replayed: new Map(), reconnectedAt: 0, ws: null, dropped: false }));
await Promise.all(fans.map((fan) => open(fan, startSeq)));
console.log(`All connected. Watching for ${seconds}s; ${dropCount} fans will drop and reconnect halfway.`);

await sleep((seconds * 1000) / 2);
const droppers = fans.slice(0, dropCount);
for (const fan of droppers) {
  fan.dropped = true;
  fan.ws.terminate();
}
await sleep(6000); // long enough to miss two or three balls
await Promise.all(droppers.map((fan) => {
  fan.reconnectedAt = Date.now();
  return open(fan, fan.seqs.at(-1) ?? startSeq);
}));
await sleep((seconds * 1000) / 2);
for (const fan of fans) fan.ws.close();

// Every fan should have the same unbroken run of seqs.
const endSeq = Math.max(...fans.map((fan) => fan.seqs.at(-1) ?? startSeq));
const expected = endSeq - startSeq;
const problems = [];
for (const fan of fans) {
  // A fan may stop one ball short if a ball arrived while the sockets were closing.
  const ok = fan.seqs.every((seq, i) => seq === startSeq + 1 + i) && fan.seqs.length >= expected - 1;
  if (!ok) problems.push(`fan ${fan.id}${fan.dropped ? ' (reconnected)' : ''}: got ${fan.seqs.length} of ${expected}, in order: ${fan.seqs.every((s, i) => s === startSeq + 1 + i)}`);
}

// Delay and spread, for balls fans got live. Missed balls replayed after a reconnect are timed apart.
const delays = [];
const spreads = [];
for (let seq = startSeq + 1; seq <= endSeq; seq += 1) {
  const live = fans.map((fan) => fan.arrivals.get(seq)).filter(Boolean);
  if (live.length === 0) continue;
  const times = live.map((a) => a.at);
  spreads.push(Math.max(...times) - Math.min(...times));
  for (const a of live) delays.push(a.at - a.savedAt);
}
const late = delays.filter((d) => d > limitMs).length;
const replays = droppers.map((fan) => ({
  count: fan.replayed.size,
  ms: fan.replayed.size ? Math.max(...[...fan.replayed.values()].map((a) => a.at)) - fan.reconnectedAt : 0,
}));

console.log(`
Balls:       ${expected} (seq ${startSeq + 1}–${endSeq})
Deliveries:  ${delays.length}
Delay:       p50 ${percentile(delays, 50)}ms · p95 ${percentile(delays, 95)}ms · max ${Math.max(...delays)}ms
Spread:      p95 ${percentile(spreads, 95)}ms · max ${Math.max(...spreads)}ms (first fan to last fan, same ball)
Over ${limitMs}ms: ${late} of ${delays.length} live deliveries
Reconnects:  ${dropCount} fans dropped for 6s; each got back ${Math.min(...replays.map((r) => r.count))}–${Math.max(...replays.map((r) => r.count))} missed balls within ${Math.max(...replays.map((r) => r.ms))}ms of reconnecting
Order:       ${problems.length === 0 ? 'every fan has every ball once, in order' : 'PROBLEMS'}`);
for (const problem of problems) console.log(`  ${problem}`);
process.exit(problems.length === 0 && late === 0 ? 0 : 1);
