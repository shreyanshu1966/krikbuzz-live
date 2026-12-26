# Krikbuzz Live plan

> This is the plan written on 21 Dec and updated as the work went on. For how the finished project works, see [README.md](../README.md) and [ARCHITECTURE.md](../ARCHITECTURE.md).

Deadline: **Sunday 27 December 2026, 11:59 PM IST**. Aim to submit by 6 PM. The live link must stay up until 31 January 2027.

Marks are split 50% project and 50% a 20-minute walkthrough of the code.

| File | What it covers |
|---|---|
| [architecture.md](architecture.md) | Services, how a ball reaches fans, reconnecting, failures |
| [features.md](features.md) | API, scoring, predictions, chat and AI rules |
| [design.md](design.md) | Logo, colours, fonts and screens |
| [testing.md](testing.md) | Proof needed for each scoring area, risks, submission |
| [index.html](index.html) | The visual plan: open it in a browser. These Markdown files are the ones kept up to date |

## Decisions

- [x] React and Node in plain JavaScript, no TypeScript
- [x] Deploy on our own server with Docker Compose
- [x] AI tools are allowed, but every line must be understood
- [x] Confirm the logo and palette
- [x] Server details: Ubuntu 24.04 VPS (KVM 2), own subdomain, ports 80 and 443
- [x] LLM provider: OpenRouter with DeepSeek V4.1 Flash (changed on 26 Dec to keep the cost low; Anthropic stays as an option), daily call caps built in
- [x] First bonus: offline scorecard (PWA), then voice Ask and wicket alerts

## Schedule

### Monday 21: live skeleton
- [x] Database tables for users, matches and balls
- [x] Sign up, log in, fan and admin roles
- [x] Docker Compose with two app instances behind Caddy
- [x] API tests and a GitHub test workflow (the workflow has not run yet)
- [x] Logo, palette and first styled page
- [x] Public GitHub repository
- [ ] Deployed with HTTPS

Done when `/api/health` works on the public link and a fan gets 403 on the admin route.

### Tuesday 22: match engine
- [x] Cricket rules as pure functions, with unit tests
- [x] Simulator with realistic outcomes and named players
- [x] Admin simulate endpoint
- [x] Scoreboard, ball-by-ball and scorecard screens

Done when the demo runs overnight and replaying every ball gives the same scorecard.

### Wednesday 23: realtime
- [x] WebSocket hub on both instances, joined by Redis (done 24 Dec, a day late)
- [x] Replay of missed balls, and client reconnect
- [x] Load and failure tests: 50 fans over two servers, worst live delay 33ms, 10 reconnects with every ball once and in order; Redis stopped: falls back to a 500ms poll with no balls lost; server restart: page back to Live in about 2.5s with the right score
- [x] Load test through Caddy in local Docker (24 Dec): 50 fans, worst live delay 28ms, 10 reconnects with every ball once and in order; app-a down: 60/60 requests and live balls OK; rolling restart of both apps: page back to Live with the right score
- [ ] Repeat the load test through Caddy on the live server
- [ ] Known: for the first few seconds after Redis goes down, some balls take up to 1.5s (looking up the missing redis host takes ~4s inside Docker); steady outage is fine at under 0.2s

Done when 50 clients on the live link get every ball within 1 second, and catch up fully after an instance restarts.

### Thursday 24: predictions and chat
- [x] Prediction lock, scoring and live leaderboard (lock test fails if the row lock is removed)
- [x] Chat, rate limit and local abuse list (AI check plugs into the same moderate function on Friday)
- [x] Both screens, checked in a browser at 1440, 820 and 390
- [x] 100 simultaneous attempts by one fan save one prediction

Done when 100 simultaneous attempts by one fan save one prediction, and none are accepted after the lock.

### Friday 25: AI
- [x] Commentary for every ball (plain line at once, AI line when ready; never holds up a ball)
- [x] Ask the match (grounded facts, refusal, number check, 3 questions per 30 s)
- [x] LLM moderation (rule checks first; AI down = 503, budget used up = rules only)
- [x] Daily budget limits
- [x] Innings summary (G2): 3 highlights from the engine, AI or plain summary, card at the top of the ball feed
- [ ] Try it with a real OPENROUTER_API_KEY and run the 40 test questions

Done when all 40 test questions pass and turning the LLM off does not slow the feed.

### Saturday 26: polish and bonus
- [x] Loading, empty, error and offline states (offline banner, saved score, chat load error)
- [x] Keyboard and screen-reader checks (skip link, tab order follows the screen, every control named)
- [ ] Check on a real phone
- [x] Offline scorecard: service worker keeps the app, the last score is saved in the browser
- [x] Voice ask: browser speech recognition fills and sends the question, spoken answers are read aloud; no mic where unsupported
- [x] `ARCHITECTURE.md` and the full `README.md`

Features freeze tonight.

### Sunday 27: check and submit
- [ ] Every test against the live link
- [ ] Bug fixes only
- [ ] Practise the walkthrough
- [ ] Submit by 6 PM

If time runs short, cut extra bonuses first, then animations, then the innings summary. Keep the live load test.
