# Design

Theme: **Pink ball, under lights**, from day-night Test cricket. Proposed, waiting for a final yes.

## Logo

Three stumps form the stem of the K, the ball's path forms its arm, and one bail is in the air. Files are in `apps/web/public`.

| File | Use |
|---|---|
| `logo-on-dark.svg`, `logo-on-light.svg` | Full name |
| `mark-on-dark.svg`, `mark-on-light.svg` | K mark, 48 px and larger |
| `favicon.svg` | Browser tab and small sizes |

Keep clear space of one ball on every side. Never tilt it, outline it or add a shadow.

## Colours

| Name | Hex | Use |
|---|---|---|
| Dusk | `#2b1140` | Header, scoreboard, main text |
| Pink ball | `#ff4f8b` | Main buttons, wickets |
| Floodlight | `#ffc83d` | Sixes, leaders |
| Outfield | `#5fe0b0` | Fours, live, correct predictions |
| Flannel | `#fff6ec` | Light background, text on dark |
| Night | `#1b0a29` | Dark mode background |
| Deep pink | `#c4124f` | Errors and pink text on light |

- Text on Pink ball is always Dusk. White on it is too hard to read.
- Fours, sixes and wickets always show 4, 6 or W as well as colour.
- The app's values are at the top of `apps/web/src/styles.css`.

## Fonts

**Baloo 2** for scores, headings and buttons. **Mukta** for reading text. Both support Hindi.

## Match screen

- **Always visible:** score, wickets, overs, run rate, target, batters, bowler, this over's balls, and live or reconnecting status.
- **Four tabs:** Feed, Predict with leaderboard, Chat, Ask. On a wide screen, show predictions and chat beside the feed.
- **Moments:** distinct reactions for a four, six and wicket, and a countdown to the prediction lock. Respect reduced-motion settings.
- **States:** loading, empty, error, offline, signed out, prediction locked, message blocked, rate limited. Each says what happened and what to do.
- **Accessibility:** full keyboard use, visible focus, 44 px buttons. Announce wickets and over ends to screen readers, not every ball.
