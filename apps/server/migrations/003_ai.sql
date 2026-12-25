-- One commentary line per ball: the AI's, or the plain line when the AI was off, slow or wrong.
-- The id gives the order lines were saved in, which is how the hub sends them out.
CREATE TABLE commentary (
  id         bigserial PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches (id),
  seq        integer NOT NULL,
  text       text NOT NULL,
  source     text NOT NULL CHECK (source IN ('ai', 'plain')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, seq)
);
CREATE INDEX commentary_feed ON commentary (match_id, id);

-- Chat attempts become attempts of any kind, so "Ask the match" has its own limit.
ALTER TABLE chat_attempts ADD COLUMN kind text NOT NULL DEFAULT 'chat';
DROP INDEX chat_attempts_recent;
CREATE INDEX chat_attempts_recent ON chat_attempts (user_id, kind, created_at);

-- AI calls made each day, per job, for the spending cap. Shared by every server and the worker.
CREATE TABLE ai_usage (
  day   date NOT NULL,
  kind  text NOT NULL,
  calls integer NOT NULL,
  PRIMARY KEY (day, kind)
);
