-- Each fan's running total across every run of a match. Updated in the same transaction that
-- scores an over, so it never disagrees with the predictions, and kept when old predictions
-- are deleted. This is the all-time leaderboard; "this match" still comes from predictions.
CREATE TABLE fan_totals (
  match_id text NOT NULL REFERENCES matches (id),
  user_id  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  points   integer NOT NULL DEFAULT 0,
  exact    integer NOT NULL DEFAULT 0,  -- predictions that got 10 points
  settled  integer NOT NULL DEFAULT 0,  -- predictions scored so far
  PRIMARY KEY (match_id, user_id)
);
CREATE INDEX fan_totals_rank ON fan_totals (match_id, points DESC, exact DESC);

-- Totals for predictions scored before this table existed.
INSERT INTO fan_totals (match_id, user_id, points, exact, settled)
SELECT match_id, user_id, sum(points), count(*) FILTER (WHERE points = 10), count(*)
FROM predictions WHERE points IS NOT NULL GROUP BY match_id, user_id;
