# Krikbuzz Live

Krikbuzz Live is a live cricket match centre. It has ball-by-ball scores over WebSockets, over predictions with a leaderboard, moderated fan chat, AI commentary on every ball and "Ask the match".

It's written in plain JavaScript: React 19 and Vite on the front end; Fastify 5, Postgres 17, Redis 7 and Caddy on the back end. Everything runs in Docker Compose, with two app instances behind Caddy.

- **Live link:** https://krikbuzz.shreyanshumaske.in
- **Demo match id:** `demo`. A ball is bowled every 2.8 seconds, and the match loops for ever.
- **Design and trade-offs:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Judge it in 3 minutes

1. Open the live link in an incognito window. The demo match is already live, so watch the balls arrive.
2. Sign up as a fan, or use a test login below.
3. Pick a runs bucket for the next over. Points arrive when that over ends, and the leaderboard updates.
4. Chat has a few simulated fans (the chat says so above the messages). Send a message of your own: yours is real. Then try sending 6 messages in 10 seconds (the 6th gets 429), or something abusive (422).
5. Ask "What's the required run rate?" and then "Who will win?". The first is answered from the data; the second is refused.
6. Turn on airplane mode for 20 seconds, then turn it off. The feed catches up with every missed ball, in order, and a note says how many balls you missed.

## Test logins

| Role | Email | Password |
|---|---|---|
| Admin (can call `/simulate`) | `grader-admin@krikbuzz.demo` | `KrikGrader-2026` |
| Fan | `fan@krikbuzz.demo` | `KrikFan-2026` |

Any new sign-up is a fan. These two accounts exist only for grading. The owner admin account is created by the migration step from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`, and passwords are stored only as argon2id hashes.

## Feature status

Everything below runs on the live link. "Tested" names the automated test that covers it.

| Brief item | Status | How it works | Tested |
|---|---|---|---|
| **M1** Sign-up, login, fan and admin roles | Done | argon2id hashes; JWT (HS256, 7 days) as a Bearer token. The role is read from the database on every request, so a demoted admin loses access at once. After 10 failed logins, that email waits 15 minutes. | `api.test.js`, contract |
| **M2** Always-live demo match | Done | The worker bowls a ball every 2.8 s. A new cycle starts when the match ends, and `seq` keeps climbing. | `engine.test.js` |
| **M3** Live feed and replay | Done | `WS /ws?matchId=&since=` sends the missed balls first and then live balls: each ball once, in `seq` order. `GET /balls?since=` gives the same balls over HTTP. | `ws.test.js`, contract, load test |
| **M4** Over predictions and leaderboard | Done | Buckets `0-5`, `6-10`, `11+`. A prediction locks when the over's first ball is bowled (409 after that). An exact bucket scores 10 points and the bucket next to it scores 3. | `play.test.js` (100 simultaneous tries save 1) |
| **M5** Chat, limit and AI moderation | Done | Max 5 messages per 10 s (429). Word lists run first (links, phone numbers, abuse in English and Hindi, shouting), then the AI checks the message (422 with a reason). | `words.test.js`, `api.test.js`, contract |
| **M6a** AI commentary for every ball | Done | One line per ball, from that ball's data only, and never on the path of the feed. See [AI](#ai). | `commentator.test.js`, `ai.test.js` |
| **M6b** Ask the match | Done | Answers only from facts the engine works out from the stored balls. Any number not in those facts turns the reply into a refusal. | `ai.test.js`, `quick.test.js` |
| **M7** Contract | Done | Endpoint names exactly as in the brief. | `scripts/contract.js`, 33 checks |
| **G1** Redis across 2 instances | Done | Redis carries "new ball" nudges between app-a and app-b. If Redis is down, a 500 ms poll keeps every ball flowing. | `ws.test.js` (two servers) |
| **G2** AI innings summary with 3 highlights | Done | The engine picks the 3 highlights and the AI writes the summary, which goes through the same number check. | `summary.test.js` |
| **Bonus** Push alerts for wickets | Done | Web Push (VAPID): the bell in the header subscribes. Alerts expire after 60 s, and a newer wicket replaces an older one. | `push.test.js`, `pusher.test.js` |
| **Bonus** PWA offline scorecard | Done | Installable. The service worker keeps the app, and the last score is saved in the browser. | checked in the browser |
| **Bonus** Voice Ask | Done | The browser's speech recognition fills in the question, and the answer is read aloud. The mic button is hidden where the browser doesn't support it. | checked in the browser |

## Run it

You need Docker. On a server, open ports 80 and 443 and point the domain at the server.

```sh
cp .env.example .env    # then fill in the secrets: every setting is explained in the file
docker compose up -d --build
```

- Locally, open http://localhost (or the port set as `HTTP_PORT`).
- On a server, set `SITE_ADDRESS` to your domain and Caddy gets the HTTPS certificate by itself.

The secrets in `.env`:

| Setting | What it is |
|---|---|
| `POSTGRES_PASSWORD`, `JWT_SECRET` | Required. `JWT_SECRET` must be at least 32 characters. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The admin account. |
| `SIM_SEED` | Fixes the demo's library of 100 matches. Keep it secret: anyone with it can see every ball ahead. |
| `OPENROUTER_API_KEY` | Turns the AI on (optional). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Turn wicket alerts on (optional). Make them with `npx web-push generate-vapid-keys`. |

After the first start with an AI key, build the commentary bank once (see [AI](#ai)):

```sh
docker compose run --rm worker node apps/worker/scripts/build-bank.js
```

### Develop without Docker for the app

You need Node 22 and Docker (for Postgres and Redis only).

```sh
npm install
npm run dev:services   # Postgres on 55432, Redis on 56379
npm run migrate
npm run dev:server     # API on http://localhost:3000
npm run dev:worker     # bowls the demo match (second terminal)
npm run dev:web        # app on http://localhost:5173 (third terminal)
```

## Tests

```sh
npm test               # unit and API tests; needs Postgres from dev:services
```

- There are 105 tests: engine 21, AI 28, worker 8, server 48.
- One server test runs two servers joined by Redis. It's skipped unless `TEST_REDIS_URL=redis://127.0.0.1:56379` is set; CI sets it.
- GitHub Actions runs every test and the web build on each push.

The tests use the Postgres password `krikbuzz`. If yours differs, set `TEST_DATABASE_URL`.

**Contract test.** This runs 33 checks of the brief's API against a running copy: health, auth and roles, balls and WebSocket replay, predictions, chat limits and moderation, Ask, and alerts. With `.env` loaded it also checks the admin route.

```sh
node apps/server/scripts/contract.js --url https://krikbuzz.shreyanshumaske.in
node --env-file=.env apps/server/scripts/contract.js --url https://krikbuzz.shreyanshumaske.in
```

**Load test.** This is the graders' check: every fan gets every ball, in order, within a second, and reconnecting fans miss nothing.

```sh
node apps/server/scripts/loadtest.js --url https://krikbuzz.shreyanshumaske.in --fans 50 --seconds 60
```

Results so far:

| Run | Worst live delay | Other results |
|---|---|---|
| 50 fans, two servers (24 Dec) | 33 ms | 10 reconnects got every ball once and in order |
| Live link, 50 fans for 60 s (27 Dec) | 18 ms spread between fans | 1,180 deliveries, none over 1 s, 10 reconnects (6 s offline) each got their 2 missed balls back in under 240 ms, every fan had every ball once and in order |
| Same, through Caddy in Docker | 28 ms | With app-a stopped, 60 of 60 requests and live balls still worked |

## AI

Runtime AI goes through [OpenRouter](https://openrouter.ai). The default model is `deepseek/deepseek-v4.1-flash-1214`, at $0.02 per million tokens in and $0.10 per million out.

- Short jobs (commentary, chat checks, summaries) run with reasoning off. Ask runs with reasoning set to low.
- Replies come back in a fixed JSON shape.
- Anthropic is available as an alternative (`AI_PROVIDER=anthropic`). Everything about the provider is in [packages/ai/src/providers.js](packages/ai/src/providers.js).

**Commentary on every ball, ahead of time.**
- The demo plays a library of 100 seeded matches in turn. Each ball has a slot, such as `3:1:17` (match 3, innings 1, the 17th ball bowled).
- `build-bank.js` plays those matches in memory once and has the AI write one line per ball, 25 balls per call.
- Each line is checked against its ball before it is saved: it can't name an event the ball doesn't have, such as a six on a single or a wicket that didn't fall; it can't name a player who isn't on the ball; and it can't use a number that isn't in the ball data.
- When a ball is bowled, the worker uses the bank line if the ball's fingerprint (its batters, bowler, runs, extras and wicket) still matches.
- If there's no bank line, the worker asks the AI live, from the same ball data only. If that also fails, it uses a plain line built from the data. The plain line is labelled `plain`, never `ai`.
- The feed never waits for commentary: lines are added after the ball is sent.
- The bank costs about $0.15–0.25 once (estimated). After that, commentary costs almost nothing.

**Ask the match.**
1. Common questions are answered by code, exactly and for free. These cover the score, the target, the required rate, who is batting or bowling, the top scorer, the best bowler, the last wicket, the partnership and any player's figures.
2. Other questions go to the AI with the same facts. It must say whether the facts answer the question.
3. Any number in its reply that isn't in the facts turns the reply into the refusal.
4. Every reply says whether the data or the AI answered it.

**Limits.**
- Ask: 3 questions per 30 s per fan, or 6 per minute per IP address for guests.
- Daily caps: `AI_ASK_PER_DAY` (500), `AI_CALLS_PER_DAY` (3,000 chat checks) and `AI_COMMENTARY_PER_DAY` (40,000).
- Past a cap, commentary falls back to plain lines, chat to the word lists, and Ask to its code answers.
- With no key at all, the site still works in the same way.

## AI usage log

AI tools were allowed by the brief. Every change was read, run and tested before it was committed.

*(Review and complete these entries before submitting.)*

| Date | Tool | What it was used for | What I decided or checked |
|---|---|---|---|
| 21 Dec | Claude Code (Claude Opus) | Planning the architecture, schedule and data model; the first Fastify, auth and Docker Compose skeleton | Plain JS, no TypeScript; own server; Postgres as the only source of truth |
| 22 Dec | Claude Code | Cricket rules and the simulator as pure functions, with unit tests | Checked the scoring rules (wides, no-balls, strike change, chase end) |
| 23–24 Dec | Claude Code | WebSocket hub, replay with `since`, Redis nudges, load and failure tests | Read the replay ordering line by line; ran the 50-fan load test and the Redis and instance outages |
| 24 Dec | Claude Code | Predictions with a row lock, leaderboard, chat with rate limit | 100 simultaneous predictions save 1 |
| 25 Dec | Claude Code | AI commentary, Ask with facts and the number check, AI moderation, innings summaries, daily caps | The AI is never on the path of the feed; refusal rules |
| 26 Dec | Claude Code | PWA, voice Ask, wicket push, chat word lists, code answers for Ask, the seeded match library and commentary bank, the OpenRouter provider; studying public repos for ideas only (no code copied) | Chose OpenRouter with DeepSeek for cost; refused any fake "AI" labels |
| 26 Dec | DeepSeek V4.1 Flash via OpenRouter | Runtime: commentary bank, live lines, chat checks, Ask, summaries | Every output is checked by code before anyone sees it |

## API

All endpoint names are exactly as in the brief.

| Method and path | Who | What it does |
|---|---|---|
| `GET /api/health` | anyone | Returns `{"status":"ok"}` |
| `POST /api/auth/signup` | anyone | `{email, password, name}` → `{token, user}` |
| `POST /api/auth/login` | anyone | `{email, password}` → `{token, user}`; 429 after 10 failures in 15 minutes |
| `GET /api/matches`, `GET /api/matches/:id` | anyone | The match list; one match with its score and latest balls |
| `GET /api/matches/:id/balls?since=<seq>` | anyone | `{balls}` after that seq, in order |
| `WS /ws?matchId=<id>&since=<seq>` | anyone | A `hello`, then the missed balls, then live balls (`"type":"ball"`), commentary lines and chat |
| `GET /api/matches/:id/commentary` | anyone | `{lines}`: commentary for the latest balls, by `seq` |
| `GET /api/matches/:id/summaries` | anyone | `{cycle, summaries}`: each finished innings with its summary and 3 highlights |
| `POST /api/matches/:id/ask` | anyone | `{question}` → `{answer, grounded, source}`; 429 past the limit |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}`; 409 if the over has started or you already predicted it |
| `GET /api/matches/:id/predictions` | fan | Your predictions in this match |
| `GET /api/matches/:id/leaderboard` | anyone | The top 20; with a token, also your place |
| `GET /api/matches/:id/chat?since=<id>` | anyone | The latest shown messages |
| `POST /api/matches/:id/chat` | fan | `{text}`; 429 after 5 in 10 s, 422 if moderation refuses it |
| `GET /api/push/key` | anyone | `{publicKey}` for subscribing; 503 if alerts are off |
| `POST`, `GET`, `DELETE /api/matches/:id/push` | fan | Subscribe a browser, check it, or turn its wicket alerts off |
| `POST /api/matches/:id/simulate` | admin | `{balls: 1-60}`: bowls that many balls at once; 403 for fans |

## Known limits

- **Some chat fans are simulated.** The worker posts a line from a written list every 10–25 seconds, and reacts a moment after a four, six or wicket, so the chat isn't empty between real visitors. They are marked `demo` in the database, can't log in, don't count towards any limit or the leaderboard, and a note above the chat says so. They never name a player or a number. Set `DEMO_FANS=off` to turn them off.
- **`/simulate` has no rate limit, on purpose.** It's admin-only, and graders' tests need to call it freely.
- **The demo is a loop of 100 seeded matches.** This is so its commentary can be written once, ahead of time. The seed stays on the server, so nobody can see the balls in advance. The bank lives only in the server's database, never in this repo.
- **Data kept:** balls, predictions and summaries for the current cycle and the 3 before it. Chat messages are kept for 7 days.
- **Run one worker only.** A second worker would bowl balls twice as fast.
- **Tested in the browser but not on a real phone yet.** Push on iPhone needs the app on the Home Screen (iOS 16.4 or later).

## Where things are

| Path | What it holds |
|---|---|
| `apps/server` | Fastify API, WebSocket hub, auth, chat moderation, migrations, and the contract and load tests |
| `apps/worker` | Bowls the demo, writes commentary and innings summaries, sends wicket alerts; `scripts/build-bank.js` |
| `apps/web` | The React app and the service worker |
| `packages/engine` | Cricket rules, the simulator, scoring and highlights, all pure functions |
| `packages/store` | All database queries, shared by the server and the worker |
| `packages/ai` | AI providers, prompts, facts, the line and number checks, code answers for Ask |
| `packages/shared` | Input rules (zod) |
| `docker-compose.yml`, `Caddyfile` | Postgres, Redis, migrate, app-a, app-b, worker, and Caddy |
