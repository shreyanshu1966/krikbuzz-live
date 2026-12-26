-- Rate limits keyed by text, for callers who may not be logged in ("ip:1.2.3.4" or "user:<id>").
CREATE TABLE rate_slots (
  key        text NOT NULL,
  kind       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_slots_recent ON rate_slots (kind, key, created_at);
