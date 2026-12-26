-- Failed logins by email, so a password can't be guessed by trying again and again.
-- Unknown emails are counted too, so the reply doesn't show which emails have accounts.
CREATE TABLE login_failures (
  email      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_failures_recent ON login_failures (email, created_at);
