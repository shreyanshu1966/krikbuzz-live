# Architecture

Postgres holds the only copy of the truth. The rule everything else follows: **a ball is saved before anyone is told about it, and the AI is never on the path a ball takes to a fan.**

## Diagram

```mermaid
flowchart LR
  W[Worker<br/>bowls every 2.8 s] -- 1 save ball, settle over<br/>one transaction --> PG[(Postgres)]
  W -- 2 nudge: matchId, seq --> R[(Redis<br/>pub/sub)]
  R -- 3 nudge --> A[app-a<br/>Fastify + WS hub]
  R -- 3 nudge --> B[app-b<br/>Fastify + WS hub]
  A -- 4 read balls after the last seq sent --> PG
  B -- 4 read --> PG
  A & B --> C[Caddy<br/>HTTPS, static files,<br/>round robin]
  C --> F[Fans: React PWA]
  W -. after the ball .-> AI[AI via OpenRouter<br/>commentary, summaries]
  A & B -. chat checks, Ask .-> AI
```

Plain text version:

```text
Worker --1 save--> Postgres <--4 read after seq-- App A, App B --> Caddy --> Fans
   |                                                ^
   +--2 nudge--> Redis ----------3 nudge------------+
   +.. after the ball ..> AI (commentary line, saved, then nudged like a ball)
```

| Part | Job |
|---|---|
| `apps/worker` | Bowls the demo match, settles predictions, writes commentary and innings summaries, sends wicket alerts, and posts the simulated fans' chat lines. Only one runs. |
| `apps/server` (app-a, app-b) | REST API, auth, chat moderation, Ask, and the WebSocket hub. Holds no state that matters. |
| Postgres | Users, balls, predictions, chat, commentary, rate limits, AI usage. |
| Redis | Only carries "new ball / new message" nudges. It's started with no saving to disk, because losing it loses nothing. |
| Caddy | HTTPS certificates, the web files, security headers, round robin to the two apps, and retrying the other app for 3 s if one is down. |
| `packages/engine` | Cricket rules, the simulator, scoring and highlights, all pure functions. The same balls always give the same scorecard. |
| `packages/store` | Every SQL query, shared by the server and the worker. |
| `packages/ai` | Providers, prompts, facts, and the checks on what the AI writes. |

## How a ball reaches a fan

1. **The worker saves the ball** in one transaction.
   - It locks the match row (`SELECT ... FOR UPDATE`), bowls the next ball with the engine, and inserts it with `seq = last_seq + 1`.
   - If the over ended, it scores the predictions for that over in the same transaction.
   - `seq` never restarts. When the match ends, `cycle` goes up and the next ball still gets the next `seq`.
2. **The worker publishes a nudge** (`{matchId, seq}`) on Redis.
3. **Each app's hub reads every ball after the last `seq` it sent** and sends each one to its fans in order. The ball is serialised once, not once per fan.
   - The nudge only says "go and look". The ball itself always comes from Postgres, so a lost or duplicated nudge can't corrupt the feed.
   - A 500 ms timer also looks, so if Redis is down balls are at most half a second late. Tested: no balls lost with Redis stopped.
4. **Commentary is written after the ball** (see AI below). It's saved and nudged the same way, and the app attaches it to its ball by `seq`.

## Reconnect and replay (`/ws?matchId=&since=N`)

The app always remembers the last `seq` it showed. When the connection drops, it reconnects with `since=N`. The waits grow after each failure (about 0.5 s, 1 s, 2 s, up to 10 s) and include some randomness, so fans don't all return at once. When the phone comes back online, it tries at once.

1. The hub adds the fan to the match's room but marks them *not ready*. While not ready, new balls only go into the room's recent list, not to this fan.
2. The hub sends a `hello` with the current `lastSeq`.
   - If some missed balls are older than what is still kept, the `hello` also says `truncated`, with the oldest `seq` still available, and the app reloads the match.
3. It sends the missed balls from Postgres, in pages of 500, until it reaches the balls in the recent list (the last 300 balls are kept in memory).
4. With no `await` in between, it sends the rest from the recent list and marks the fan *ready*.

Because the fan is added before the reading starts, no ball can fall into a gap between "read the old ones" and "start sending live ones". Each fan also has a `sentSeq`, and a ball is only sent if its `seq` is higher, so no ball is sent twice.

After reconnecting, the app shows a note: "Back live. You missed N balls", with what happened.

Other protections:
- Every socket is pinged every 20 s, and a socket that misses a pong is closed.
- A socket with more than 1 MB waiting to be sent is dropped. It reconnects and replays, rather than filling the server's memory.

## Data model

| Table | Key | What it holds |
|---|---|---|
| `users` | `id` (uuid), `email` unique | Name, argon2id `password_hash`, `role` (`fan` or `admin`) |
| `matches` | `id` (`demo`) | Teams, `status`, `cycle`, `last_seq` (never goes back) |
| `balls` | `(match_id, seq)` | `cycle`, `innings`, `over`, `ball_in_over`, striker, non-striker, bowler, `runs_bat`, `extras`, `extra_type`, `wicket_type`, `player_out`, `slot` |
| `predictions` | unique `(match_id, cycle, innings, over, user_id)` | `bucket`; `over_runs` and `points` are filled in when the over ends |
| `fan_totals` | `(match_id, user_id)` | `points`, `exact`, `settled`; the leaderboard reads this table only |
| `chat_messages` | `id` | `text`, `status` (`shown` or `blocked`), `reason` |
| `commentary` | unique `(match_id, seq)` | One line per ball; `source` is `ai` or `plain` |
| `commentary_bank` | `slot` | A line written ahead of time, and the `fingerprint` of the ball it was written for |
| `innings_summaries` | `(match_id, cycle, innings)` | The summary `text`, 3 `highlights` (from the engine), `source` |
| `push_subscriptions` | `endpoint` | The browser's push address and keys, per match and fan |
| `rate_slots`, `chat_attempts`, `login_failures` | indexed by key and time | Sliding-window limits for Ask, chat and logins |
| `ai_usage` | `(day, kind)` | AI calls per day, for the daily caps |

Migrations are plain SQL in `apps/server/migrations`. They run once, in order, from the `migrate` service before the apps start.

Data that is cleaned up:
- **Every hour:** balls, predictions and summaries older than the current cycle and the 3 before it are deleted. Points in `fan_totals` stay.
- **Chat** older than 7 days is deleted.
- **Rate-limit rows** are deleted once they're out of their window.

## Correctness under concurrency

| Risk | Answer |
|---|---|
| Two balls getting the same `seq` | The worker holds the match row lock (`FOR UPDATE`) while saving. |
| A prediction after the over starts | Saving a prediction reads the match row `FOR SHARE`, so it waits for a ball being saved, then checks the over hasn't started (409 if it has). |
| A fan predicting the same over twice at once | The unique key on `predictions`. Tested: 100 simultaneous tries save exactly 1. |
| Rate limits across two app instances | Limits are counted in Postgres under an advisory lock per fan, not in an app's memory, so the 5-in-10 s chat limit holds whichever app gets the request. |
| Points counted twice | Settling an over and updating `fan_totals` happen in the ball's transaction. |

## AI: how it is kept from inventing stats

The AI is never trusted with numbers. Code works them out, and code checks the AI's output before anyone sees it.

**Commentary (M6a, "from the ball data only").**
- The model gets one ball's data and nothing else: the over and ball number, the bowler, the batters, the runs, extras and the wicket, plus a plain description such as "FOUR".
- It's told it doesn't know the score, and must not invent records, fielders or venues.
- Every line is checked against its ball:
  - **Events:** a line can't say six, four or wicket unless the ball had that event, and it can't miss a wicket that fell.
  - **Names:** the only players it may name are those on the ball.
  - **Numbers:** every number must appear in the ball data.
- A line that fails is retried once, with the reason, and then replaced by the plain line.

**Commentary bank (cost).**
- The demo loops a library of 100 matches made by a seeded random generator. `SIM_SEED` is secret and stays in the server's `.env`. A slot is `cycle % 100 : innings : delivery`.
- `build-bank.js` writes and checks one line per slot once, about 24,000 lines for an estimated $0.15–0.25.
- When a ball is bowled, the worker uses the bank line only if the ball's fingerprint matches the one the line was written for. Otherwise it writes a live line, using the same checks.
- Without the bank, a line per ball every 2.8 s would mean about 30,900 AI calls a day.

**Ask the match (M6b).**
- `buildFacts` turns the stored balls into facts: the score, run rates, the chase, batting and bowling figures, partnerships and the last wicket.
- Common questions are answered by code straight from those facts.
- For other questions, the model gets the facts and the question. It must return `{answerable, answer}`.
- The reply becomes the refusal if `answerable` is false, or if any number in the answer isn't in the facts or the question.
- The model is also told what the data never covers: earlier matches and careers; the venue, pitch, weather, toss and umpires; player records and background; and who will win.

**Moderation.**
- Word lists run first: links, emails, phone numbers, spam, shouting, and abuse in English, Hindi and Devanagari, including look-alike letters, spaced-out letters and masked words. They're free and instant.
- Then the AI classifies the message.
- If the AI fails, the message is not shown, and the sender gets 503 "try again": abuse can't be unsent. If the daily budget is used up, the word lists alone decide.

**Provider.**
- OpenRouter with `deepseek/deepseek-v4.1-flash-1214`, using a fixed JSON reply shape.
- Busy or failed requests (429 and 5xx) are retried.
- Every AI call is counted against a daily cap, and every AI feature has a plain fallback.

## Trade-offs

| Choice | Why | Cost |
|---|---|---|
| Postgres as the only truth, Redis only for nudges | Replay and correctness come from one place; a Redis outage only adds up to 500 ms | Every nudge is a small query per match per app (not per fan) |
| A hub on each app, not a separate realtime service | Fewer moving parts for 2 instances | Each app holds its own sockets; scaling means more apps |
| One worker | `seq` and the 2.8 s pace stay simple | A worker restart pauses the match for a few seconds, then it rebuilds the match from stored balls |
| Commentary bank from a seeded library | Real AI lines on every ball for about $0.20 instead of about 30,900 calls a day | The demo repeats after 100 matches; the seed must stay secret |
| Code answers before AI for Ask | Exact and free for the common questions | A list of question patterns to maintain |
| Leaderboard from `fan_totals` | One indexed read, however many predictions there are | Totals must be updated in the same transaction as the settle |
| Limits in Postgres | Correct across both apps, with no extra service | One write per chat message or question |
| Plain JS, ESM, no TypeScript | The brief's stack choice; zod checks every input at the edge | Fewer compile-time checks, so more tests |

## What breaks first at 100,000 fans

1. **The two hubs' outgoing bandwidth.**
   - A ball is about 400 bytes. Sending it to 100,000 sockets is 40 MB every 2.8 s, about 115 Mbit/s before TLS and framing, and it goes out in bursts.
   - Also, 100,000 sockets on two Node processes means a lot of memory and event-loop time.
   - Fix: more app machines behind the load balancer, each with fewer sockets, and smaller messages (send only the ball, which already happens, and compress).
2. **A mass reconnect** after a deploy or network blip. 100,000 replays at once would hit Postgres.
   - What already helps: replay comes from the in-memory recent list (the last 300 balls) when it covers the gap, and clients wait a random time before reconnecting.
   - Next steps: a longer jitter, and a Postgres read replica for replays.
3. **Chat at that scale.**
   - The limit and moderation path writes to Postgres for every message, and sending every message to every fan doesn't work for 100,000 people.
   - Fix: move rate limits to Redis, sample or split chat into rooms, and queue moderation.
4. **The AI** is not the bottleneck. Commentary comes from the bank, and Ask and chat checks are capped per fan and per day.

The ball feed itself (one writer, one insert every 2.8 s) is never the problem.
