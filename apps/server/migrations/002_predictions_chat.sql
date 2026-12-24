-- One prediction per fan per over. "cycle" is which run of the looping demo match it belongs to.
CREATE TABLE predictions (
  id         bigserial PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches (id),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  cycle      integer NOT NULL,
  innings    smallint NOT NULL CHECK (innings IN (1, 2)),
  over       smallint NOT NULL CHECK (over BETWEEN 1 AND 20),
  bucket     text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  over_runs  integer,   -- filled in when the over ends
  points     smallint,  -- 10, 3 or 0 once the over ends; null until then
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, cycle, innings, over, user_id)
);
-- The unique index above also finds every prediction for one over, which is what settling needs.
CREATE INDEX predictions_by_fan ON predictions (match_id, cycle, user_id);

-- Every message, shown or blocked. Blocked ones are kept so moderation can be checked later.
CREATE TABLE chat_messages (
  id         bigserial PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches (id),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text       text NOT NULL,
  status     text NOT NULL CHECK (status IN ('shown', 'blocked')),
  reason     text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_feed ON chat_messages (match_id, id);

-- Each attempt to send, counted before moderation, so 20 messages sent at once can't all
-- slip under the limit while they wait for the moderator.
CREATE TABLE chat_attempts (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_attempts_recent ON chat_attempts (user_id, created_at);
