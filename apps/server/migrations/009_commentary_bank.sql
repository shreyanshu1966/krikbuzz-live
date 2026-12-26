-- The demo loops through a fixed library of seeded matches (see nextSeededBall). slot names a
-- ball's place in that library, "match:innings:delivery"; balls bowled without a seed have none.
ALTER TABLE balls ADD COLUMN slot text;

-- AI commentary written ahead of time, one line per slot, from that ball's data only.
-- fingerprint is the ball the line was written for: a line is used only if the ball bowled
-- in that slot is the same ball (so a changed seed or engine can never show a wrong line).
CREATE TABLE commentary_bank (
  slot        text PRIMARY KEY,
  fingerprint text NOT NULL,
  text        text NOT NULL,
  model       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
