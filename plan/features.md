# Features and rules

## API

| Endpoint | Access | Behaviour | Built |
|---|---|---|---|
| `GET /api/health` | Public | Exactly `{"status":"ok"}` | Yes |
| `POST /api/auth/signup` | Public | 201 with token and user; 400 bad input, 409 used email | Yes |
| `POST /api/auth/login` | Public | Token and user; 401 wrong login | Yes |
| `GET /api/matches` | Public | Always includes `demo` | Yes; `nextOver` to add |
| `GET /api/matches/:id` | Public | Full score and the last 60 balls; 404 unknown match | Yes |
| `GET /api/matches/:id/balls?since=` | Public | Later balls in order; 404 unknown match | Yes |
| `WS /ws?matchId=&since=` | Public | Replay, then live. Only ball messages carry `seq` | |
| `POST /api/matches/:id/predictions` | Signed in | 201; 400 bad input, 409 locked or repeated | |
| `GET /api/matches/:id/leaderboard` | Public | Ranked by points, with a fixed tie-break | |
| `POST /api/matches/:id/chat` | Signed in | 201; 429 over the limit, 422 abuse | |
| `POST /api/matches/:id/ask` | Signed in | 200 with `answer`, including refusals | |
| `POST /api/matches/:id/simulate` | Admin | 401 no token, 403 fan | Yes |

## Scoring

- Wides and no-balls add runs but are not legal balls.
- Byes and leg byes go to the team, not the batter or bowler.
- A run-out is not credited to the bowler.
- Strike changes on odd runs and at the end of an over.
- An innings ends at 20 overs, 10 wickets, or when the target is passed.
- Run rate is runs ÷ (legal balls ÷ 6), and 0 before the first legal ball.
- The first over is over 1 everywhere in the API.

## Predictions

- Fans predict the next over while the current one is bowled.
- Saving a prediction and starting an over take the same database lock, so a late one cannot get in.
- One prediction per fan, match, cycle, innings and over, enforced by a unique key.
- Buckets are `0-5`, `6-10` and `11+`. Extras count.
- 10 points for the right bucket, 3 for a neighbouring one. This is our reading of "the next one" in the brief.
- Scoring twice must not pay twice.
- In the last over of a match, accept a prediction for over 1 of the next cycle.
- If the over is never bowled, void the prediction. If the innings ends mid-over, score the runs made.

## Chat

Check in this order: signed in (401), valid text (400), rate limit of 5 messages in 10 seconds (429), then moderation (422). Save and send only approved messages.

A local list catches clear abuse in English, Hindi and Hinglish. The LLM judges the rest within 2 seconds. If it is down, allow messages that pass the list and log them.

## AI

The AI writes sentences; the database supplies the numbers.

**Commentary.** About 1,000 AI lines are written ahead, with blanks for player names, so every ball gets a line at once. Wickets and boundaries get a fresh model call when fans are watching and the budget allows. Commentary is sent as its own message after the ball.

**Ask the match.**
1. The model picks from a fixed list of queries. It never writes SQL.
2. The server runs the query on stored balls.
3. The model words the answer from that result only.
4. If the answer has a number or player not in the result, use a template instead.

If no query fits: "I can't answer that from this match's data."

**Innings summary.** Code works out the facts, the model writes exactly three highlights, and the same number check applies.

**Budget.** Separate daily limits, in this order of priority: moderation, questions, commentary. Use timeouts, and pause for a minute after repeated failures.
