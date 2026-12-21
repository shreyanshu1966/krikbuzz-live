CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE matches (
  id         text PRIMARY KEY,
  team_a     text NOT NULL,
  team_b     text NOT NULL,
  status     text NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'finished')),
  cycle      integer NOT NULL DEFAULT 1,  -- goes up each time the demo match starts again
  last_seq   integer NOT NULL DEFAULT 0,  -- never goes back, even in a new cycle
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per delivery. Rows are added, never edited.
CREATE TABLE balls (
  match_id      text NOT NULL REFERENCES matches (id),
  seq           integer NOT NULL CHECK (seq > 0),
  cycle         integer NOT NULL,
  innings       integer NOT NULL CHECK (innings IN (1, 2)),
  over          integer NOT NULL CHECK (over >= 1),   -- the first over is 1
  ball_in_over  integer NOT NULL CHECK (ball_in_over >= 1),
  striker       text NOT NULL,
  non_striker   text NOT NULL,
  bowler        text NOT NULL,
  runs_bat      integer NOT NULL DEFAULT 0 CHECK (runs_bat >= 0),
  extras        integer NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type    text CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  wicket_type   text,
  player_out    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);

INSERT INTO matches (id, team_a, team_b) VALUES ('demo', 'Mumbai Mavericks', 'Chennai Chargers');
