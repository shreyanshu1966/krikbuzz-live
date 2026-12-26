// Contract test: checks a running Krikbuzz Live (local or the live link) against the brief's API.
//
//   node apps/server/scripts/contract.js --url https://your-site
//   node --env-file=.env apps/server/scripts/contract.js --url http://localhost   # also checks the admin route
//
// It makes one throwaway fan account. The admin check runs only when ADMIN_EMAIL and
// ADMIN_PASSWORD are set in the environment; they are never printed. Exits 1 if any check fails.
import { randomBytes } from 'node:crypto';

const flag = process.argv.indexOf('--url');
const BASE = (flag > 0 ? process.argv[flag + 1] : 'http://localhost').replace(/\/$/, '');
const env = process.env;
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

// Health and the web app
const health = await call('GET', '/api/health');
check('GET /api/health is exactly {"status":"ok"}', health.status === 200 && health.text === '{"status":"ok"}', health.text);
const page = await call('GET', '/');
check('web app is served', page.status === 200 && page.text.includes('<div id="root">'));
const deep = await call('GET', '/some/deep/link');
check('unknown page falls back to the app', deep.status === 200 && deep.text.includes('<div id="root">'));
check('unknown API path is JSON 404', (await call('GET', '/api/nope')).status === 404);

// Accounts and roles
const tag = randomBytes(3).toString('hex');
const password = randomBytes(12).toString('hex');
const signup = await call('POST', '/api/auth/signup', { email: `smoke-${tag}@krikbuzz.test`, password, name: 'Test Fan', role: 'admin' });
check('sign-up gives a fan, even when asking for admin', signup.status === 201 && signup.json.user.role === 'fan', `role ${signup.json?.user?.role}`);
const fan = signup.json.token;
const login = await call('POST', '/api/auth/login', { email: `smoke-${tag}@krikbuzz.test`, password });
check('login works', login.status === 200 && login.json.token);
check('wrong password is 401', (await call('POST', '/api/auth/login', { email: `smoke-${tag}@krikbuzz.test`, password: 'nope-nope' })).status === 401);
check('simulate without a token is 401', (await call('POST', '/api/matches/demo/simulate', {})).status === 401);
check('simulate as a fan is 403', (await call('POST', '/api/matches/demo/simulate', {}, fan)).status === 403);
let admin = null;
if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
  const a = await call('POST', '/api/auth/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  admin = a.json?.token;
  check('admin can log in', a.status === 200 && a.json.user.role === 'admin');
}

// Matches and balls
const list = await call('GET', '/api/matches');
check('GET /api/matches lists the demo', list.status === 200 && list.json.matches.some((m) => m.id === 'demo'));
const match = await call('GET', '/api/matches/demo');
const lastSeq = match.json.lastSeq;
const since = Math.max(0, lastSeq - 20);
const balls = await call('GET', `/api/matches/demo/balls?since=${since}`);
const seqs = balls.json.balls.map((b) => b.seq);
check('balls since a seq come back in order, all with type "ball"', seqs.every((s, i) => s === since + 1 + i) && balls.json.balls.every((b) => b.type === 'ball'), `${seqs.length} balls`);
check('bad since is 400', (await call('GET', '/api/matches/demo/balls?since=-1')).status === 400);
check('unknown match is 404', (await call('GET', '/api/matches/nope/balls')).status === 404);
await new Promise((r) => setTimeout(r, 3000));
const later = await call('GET', '/api/matches/demo');
check('the worker is bowling (new balls within 3s)', later.json.lastSeq > lastSeq, `${lastSeq} -> ${later.json.lastSeq}`);
if (admin) {
  const sim = await call('POST', '/api/matches/demo/simulate', { balls: 3 }, admin);
  check('admin simulate bowls 3 balls', sim.status === 200 && sim.json.balls.length === 3);
}

// Predictions and leaderboard
const { score } = (await call('GET', '/api/matches/demo')).json; // fresh: simulate just bowled more
const now = score.innings.at(-1);
const started = Math.floor(now.legalBalls / 6) + (now.bowler === null ? 0 : 1);
const target = started < 20 ? { innings: score.innings.length, over: started + 1 } : { innings: 2, over: 1 };
const p1 = await call('POST', '/api/matches/demo/predictions', { ...target, bucket: '6-10' }, fan);
check('prediction for the next over is accepted', p1.status === 201, `${p1.status} ${p1.json?.error ?? ''}`);
const p2 = await call('POST', '/api/matches/demo/predictions', { ...target, bucket: '0-5' }, fan);
check('second prediction for the same over is 409', p2.status === 409);
const lock = await call('POST', '/api/matches/demo/predictions', { innings: score.innings.length, over: Math.max(1, started), bucket: '0-5' }, fan);
check('prediction for an over that has started is 409', started === 0 || lock.status === 409, lock.json?.error);
check('predicting needs a login', (await call('POST', '/api/matches/demo/predictions', { ...target, bucket: '0-5' })).status === 401);
const board = await call('GET', '/api/matches/demo/leaderboard', null, fan);
check('leaderboard shows the fan', board.status === 200 && board.json.me?.you === true);

// Chat
const c1 = await call('POST', '/api/matches/demo/chat', { text: `Enjoying the match (test ${tag})` }, fan);
check('chat message is accepted', c1.status === 201);
const c2 = await call('POST', '/api/matches/demo/chat', { text: 'you idiot' }, fan);
check('abusive message is 422', c2.status === 422, c2.json?.error);
// The flood is made of messages moderation blocks: they still count towards the limit, but they
// never show, so running this against the live link leaves one friendly line in the chat.
const flood = await Promise.all([1, 2, 3, 4, 5].map((i) => call('POST', '/api/matches/demo/chat', { text: `you idiot ${i}` }, fan)));
const codes = flood.map((r) => r.status);
check('rate limit: 6th and later messages in 10s are 429 with Retry-After', codes.filter((c) => c === 429).length === 2 && flood.find((r) => r.status === 429)?.headers.get('retry-after'), codes.join(','));
const recent = await call('GET', '/api/matches/demo/chat');
check('chat history shows the message but not the blocked one', recent.json.messages.some((m) => m.text === `Enjoying the match (test ${tag})`) && !recent.json.messages.some((m) => m.text === 'you idiot'));

// WebSocket: a fan who reconnects with "since" gets the missed balls in order, then live ones.
{
  const { lastSeq: now } = (await call('GET', '/api/matches/demo')).json;
  const from = Math.max(0, now - 10);
  const wsUrl = `${BASE.replace(/^http/, 'ws')}/ws?matchId=demo&since=${from}`;
  const seen = [];
  const started = Date.now();
  let liveDelayMs = null;
  await new Promise((resolve) => {
    const ws = new WebSocket(wsUrl);
    const stop = setTimeout(() => { ws.close(); resolve(); }, 9000);
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type !== 'ball') return;
      seen.push(message.seq);
      if (message.seq > now && liveDelayMs === null) liveDelayMs = Date.now() - new Date(message.at).getTime();
      if (message.seq > now + 1) { clearTimeout(stop); ws.close(); resolve(); }
    };
    ws.onerror = () => { clearTimeout(stop); resolve(); };
  });
  const inOrder = seen.length > 0 && seen.every((seq, i) => seq === from + 1 + i);
  check('WebSocket replays missed balls in order, then live ones, each with type "ball"', inOrder && seen.at(-1) > now, `${seen.length} balls in ${Date.now() - started} ms`);
  // Uses the ball's saved time, so it is only exact when this machine's clock matches the server's.
  check('a live ball arrives within 1 second of being saved', liveDelayMs !== null && liveDelayMs < 1000, `${liveDelayMs} ms`);
}

// AI: commentary for every ball, and "Ask the match" (503 means the server runs without an AI key).
const lines = await call('GET', '/api/matches/demo/commentary');
check('commentary lines come with the ball they describe', lines.status === 200 && lines.json.lines.length > 0 && lines.json.lines.every((l) => Number.isInteger(l.seq) && l.text));
const ask = await call('POST', '/api/matches/demo/ask', { question: 'Who is the top scorer?' }, fan);
check('ask answers (or says the AI is off)', (ask.status === 200 && typeof ask.json.answer === 'string') || ask.status === 503, `${ask.status} ${ask.json?.answer ?? ask.json?.error ?? ''}`.slice(0, 90));
const refuse = await call('POST', '/api/matches/demo/ask', { question: 'What is the weather in Mumbai?' }, fan);
check('ask refuses what the match data cannot answer', refuse.status === 503 || (refuse.status === 200 && refuse.json.grounded === false), `${refuse.status} ${refuse.json?.answer ?? ''}`.slice(0, 90));
const guestAsk = await call('POST', '/api/matches/demo/ask', { question: 'What is the score?' });
check('ask works without a login too', [200, 503].includes(guestAsk.status), String(guestAsk.status));
check('innings summaries are listed', (await call('GET', '/api/matches/demo/summaries')).status === 200);
const key = await call('GET', '/api/push/key');
check('wicket alerts: public key given out (or alerts off)', (key.status === 200 && key.json.publicKey) || key.status === 503, String(key.status));

console.log(results.join('\n'));
const passed = results.filter((r) => r.startsWith('PASS')).length;
console.log(`\n${passed}/${results.length} passed against ${BASE}`);
process.exitCode = passed === results.length ? 0 : 1;
