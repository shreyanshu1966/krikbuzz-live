-- Browsers that asked for a push notification when a wicket falls in a match.
-- The endpoint is the browser's own push address (Google, Mozilla, Apple or Microsoft),
-- and p256dh and auth are the keys that encrypt the message for that browser only.
CREATE TABLE push_subscriptions (
  endpoint   text PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches (id),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_match ON push_subscriptions (match_id);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id, created_at);
