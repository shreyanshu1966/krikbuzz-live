# Testing and submission

## Proof for each scoring area

| Area | Points | Proof |
|---|---|---|
| Realtime | 20 | 50 clients for 10 minutes on the live link: no gaps, no repeats, every ball within 1 second. Then disconnect clients and restart an instance, and check that every ball is recovered |
| AI features | 18 | 40 questions: answerable, unanswerable, misleading and prompt injection. Check every number against SQL |
| Predictions | 15 | Race test at the lock, repeat scoring, and every special case in [features.md](features.md) |
| Engineering | 15 | Contract tests in CI and on the live link, engine unit tests, complete docs |
| Live feed and data | 12 | Ten full matches: batter runs plus extras equal the total, and replay equals the stored score |
| Auth and roles | 10 | Forged, expired and missing tokens fail; signing up as admin creates a fan (passing locally) |
| Fan chat | 10 | Two browsers on different instances see each message; the sixth is refused; abuse gets 422 |
| Bonus | +30 | Shown on a real phone using the live link |

## Risks

| Risk | Plan |
|---|---|
| The demo stops in January | Alert on the age of the latest ball, not only `/api/health`. Restart the server on purpose on Saturday |
| LLM credit runs out | Spending cap, prewritten commentary, and keyword matching for common questions |
| The disk fills up | Delete old cycles hourly, rotate logs, alert at 80% |
| Hidden tests read the brief differently | Keep its exact field names and paths. Add fields, but never rename them |
| Clocks disagree in load tests | Measure the offset before judging the 1-second limit |
| The one server fails | Keep a database dump elsewhere and practise one full redeploy |

## Before submitting

- [ ] Public repository, created after 21 December, 12 AM
- [ ] `README.md` and `ARCHITECTURE.md` complete
- [ ] Small commits spread across the week
- [ ] No secrets anywhere in Git history
- [ ] Live link works in a private window and on mobile data
- [ ] Server and LLM credit last through 31 January, with alerts on
- [ ] Three-line summary under 600 characters
