-- The summary written when an innings ends: one per innings of each run of the demo match.
CREATE TABLE innings_summaries (
  match_id   text NOT NULL REFERENCES matches (id),
  cycle      integer NOT NULL,
  innings    smallint NOT NULL CHECK (innings IN (1, 2)),
  text       text NOT NULL,
  highlights jsonb NOT NULL, -- three { kind, title, text }, always worked out by the engine
  source     text NOT NULL CHECK (source IN ('ai', 'plain')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, cycle, innings)
);
