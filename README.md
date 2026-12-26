# Krikbuzz Live

A live cricket match centre: ball-by-ball scores, over predictions, fan chat and AI commentary.

**Status:** work in progress. Accounts, roles, the always-live demo match, the scoreboard and scorecard, the live WebSocket feed with replay of missed balls, over predictions with a leaderboard, moderated chat, AI commentary for every ball, "Ask the match", AI moderation, innings summaries, wicket push notifications, an installable PWA with an offline scorecard (it opens with no network and shows the last score it saw) and voice questions work.

Built with React, Fastify, Postgres, Redis and Caddy, in plain JavaScript.

## Run everything in Docker

1. Copy `.env.example` to `.env` and fill in the secrets.
2. Run `docker compose up -d --build`.
3. Open http://localhost, or the port you set as `HTTP_PORT`.

On a server, set `SITE_ADDRESS` to your domain. Caddy then gets an HTTPS certificate by itself, as long as ports 80 and 443 are open and the domain points to the server.

## AI

The AI uses Claude through the official Anthropic SDK (`packages/ai`). Set `ANTHROPIC_API_KEY` in `.env` to switch it on (create a key in the Claude Console). Two models share the work:

- **Commentary, chat checks and innings summaries** use `AI_FAST_MODEL`, by default `claude-haiku-5-5`, with thinking off. One ball every 2.5 seconds is about 34,600 lines a day, so each line gets only the facts it needs (the live innings, the batters, this bowler, the chase): about 650 tokens in and 45 out, roughly $3 a day for every ball.
- **Ask the match** uses `AI_MODEL`, by default `claude-opus-5-6` (needs 30-day data retention on your Anthropic organisation), where getting the numbers right matters most. If it declines a request, the API retries on a fallback model.

Without a key everything still works: each ball gets a plain line made from its data, chat uses only the rule checks, and `POST /ask` answers 503. `AI_COMMENTARY_PER_DAY` (40,000), `AI_ASK_PER_DAY` (500) and `AI_CALLS_PER_DAY` (3,000 chat checks) are daily safety nets; past one, commentary falls back to plain lines, chat to the rule checks and Ask to 503.

How answers stay true: the engine works out the facts (scores, rates, the chase) from the saved balls, and the AI gets only those. It must say when the facts don't answer a question, and any number in its reply that isn't in the facts turns the reply into a refusal.

## Wicket alerts (push notifications)

A logged-in fan taps the bell in the header and the browser subscribes with its own push service (Google, Mozilla, Apple or Microsoft). The server keeps that address; when a wicket falls, the worker sends an encrypted message to every subscribed browser, and the service worker (`apps/web/public/sw.js`) shows it, even with the tab closed. Tapping it opens the match.

- Make the key pair once with `npx web-push generate-vapid-keys` and put it in `.env` as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Without them the bell is hidden.
- Sending never holds up the bowling loop. Each alert lives 60 seconds at the push service, since a late wicket alert is old news, and a newer wicket replaces the last one.
- The server only accepts addresses on the known push services, so nobody can make it post to anywhere else.
- Push needs HTTPS (or localhost). On iPhone it works once the app is added to the Home Screen (iOS 16.4 and later).

## Develop

You need Node 22 and Docker.

```sh
npm install
npm run dev:services   # Postgres on 55432, Redis on 56379
npm run migrate
npm run dev:server     # http://localhost:3000
npm run dev:worker     # bowls the demo match, in a second terminal
npm run dev:web        # http://localhost:5173, in a third terminal
npm test               # needs Postgres from dev:services
```

The tests expect the Postgres password `krikbuzz`. If yours differs, set `TEST_DATABASE_URL`. Set `TEST_REDIS_URL=redis://127.0.0.1:56379` to also test two servers passing balls through Redis.

Contract test: 33 checks of the brief's API against a running copy (health, auth and roles, balls and replay over the WebSocket, predictions, chat limits and moderation, AI and wicket alerts). Run it against the live link before submitting:

```sh
node apps/server/scripts/contract.js --url https://your-site
node --env-file=.env apps/server/scripts/contract.js --url http://localhost   # also checks the admin route
```

Load test, the same check the graders run (every fan gets every ball, in order, within a second):

```sh
node apps/server/scripts/loadtest.js --url https://your-site --fans 50 --seconds 60
```

## API

| Method and path | Who | What it does |
|---|---|---|
| `GET /api/health` | anyone | `{"status":"ok"}` |
| `POST /api/auth/signup`, `POST /api/auth/login` | anyone | `{token, user}` |
| `GET /api/matches`, `GET /api/matches/:id` | anyone | Match list; one match with its score and latest balls |
| `GET /api/matches/:id/balls?since=<seq>` | anyone | `{balls}` after that seq, in order |
| `WS /ws?matchId=<id>&since=<seq>` | anyone | Missed balls after `since`, then live balls, commentary lines and chat |
| `GET /api/matches/:id/commentary` | anyone | `{lines}`: the commentary for the latest balls, by `seq` |
| `GET /api/matches/:id/summaries` | anyone | `{cycle, summaries}`: each finished innings with its summary and 3 highlights |
| `POST /api/matches/:id/ask` | fan | `{question}` → `{answer, grounded}`; refuses what the match data can't answer; 429 after 3 in 30 seconds; 503 if AI is off |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}` with bucket `0-5`, `6-10` or `11+`; 409 once the over has started or if already predicted |
| `GET /api/matches/:id/predictions` | fan | Your predictions in this match |
| `GET /api/matches/:id/leaderboard` | anyone | Top 20; with a token, also your place |
| `GET /api/matches/:id/chat?since=<id>` | anyone | Latest shown messages |
| `POST /api/matches/:id/chat` | fan | `{text}`; 429 after 5 in 10 seconds, 422 if moderation refuses it |
| `GET /api/push/key` | anyone | `{publicKey}` for subscribing; 503 if alerts are off |
| `POST /api/matches/:id/push` | fan | The browser's push subscription → wicket alerts for this match |
| `GET /api/matches/:id/push?endpoint=` | fan | `{subscribed}`: is this browser on? |
| `DELETE /api/matches/:id/push` | fan | `{endpoint}`: alerts off |
| `POST /api/matches/:id/simulate` | admin | `{balls: 1-60}`: bowls balls at once |

## Where things are

| Path | What it holds |
|---|---|
| `apps/server` | API, sign-in and database migrations |
| `apps/web` | React app |
| `apps/worker` | Bowls the demo match for ever and writes a commentary line for every ball |
| `packages/engine` | Cricket rules and simulator |
| `packages/store` | Saving and loading matches |
| `packages/ai` | Claude calls, the match facts it is given, and the number check |
| `packages/shared` | Input rules |
| `docker-compose.yml` | All services, with two app instances behind Caddy |
