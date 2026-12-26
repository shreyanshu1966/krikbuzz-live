# Architecture

Written as the plan on 21 Dec. Everything here is now built; the current design is in [ARCHITECTURE.md](../ARCHITECTURE.md).

```text
Worker --1 save--> Postgres
       |                        ^
   2 publish                    | replay
       v                        |
     Redis --3 fan out--> App A and App B --> Caddy --> Fans
```

A ball is saved before it is published, so anything a fan sees can be replayed. The LLM is not on this path, so a slow model cannot delay a ball.

## Parts

| Part | Job |
|---|---|
| `apps/web` | React app |
| `apps/server` | Fastify API, and the WebSocket hub |
| `apps/worker` | Bowls the demo match. Prediction scoring and AI jobs |
| `packages/engine` | Cricket rules and simulator, as pure functions |
| `packages/store` | Saving and loading matches, shared by the server and worker |
| `packages/shared` | Input validation rules |
| Postgres | The permanent record |
| Redis | Passes balls between instances, and chat rate limits |
| Caddy | HTTPS, the web files, and sharing requests between instances |

## Connecting with `since=N`

1. Add the socket to the match, and hold its live balls in a buffer.
2. Read every ball after N from Postgres and send them in order.
3. Send the buffered balls, skipping any already sent.
4. Switch the socket to live.

Subscribing before reading closes the gap in which a ball could be missed.

## Rules for the ball sequence

- `seq` never restarts. The demo loops into a new `cycle`, but `seq` keeps climbing, so a returning fan's position stays valid.
- Bowl every 2.8 seconds (the brief asks for at least one ball every 3 seconds), including between overs and innings.
- That is about 34,560 balls a day. Keep the current cycle and the last three, and delete older balls. Keep predictions and points.
- If a fan asks for a deleted `seq`, send everything still kept and report the oldest one available.

## When something fails

| Failure | Response |
|---|---|
| Redis drops a message | The hub sees a gap in `seq`, or 4 seconds of silence, and reads from Postgres |
| The worker restarts | It rebuilds the match from stored balls (built). A row lock keeps `seq` unbroken; run only one worker so the pace stays right |
| A phone goes quiet | Ping every 20 seconds and close dead sockets |
| A socket is too slow | Drop it; it reconnects and replays |
| Everyone reconnects at once | Clients wait a random time, and hubs replay recent balls from memory |

## Scaling to 100,000 fans

The two hubs on one server break first. A 400-byte ball to 100,000 fans is 40 MB every 2.5 seconds, about 128 Mbit/s before overhead, sent in bursts. A mass reconnect on Postgres comes next. The answer is more hub machines, replay from memory, random reconnect delays and a separate database.
