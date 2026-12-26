-- Simulated fans that chat while the demo match plays. They are marked, so the chat can say
-- so, and they can never log in (their password hash is not a real one).
ALTER TABLE users ADD COLUMN demo boolean NOT NULL DEFAULT false;
