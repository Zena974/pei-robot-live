CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  label TEXT NOT NULL,
  server TEXT NOT NULL,
  currency TEXT NOT NULL,
  leverage TEXT NOT NULL DEFAULT '1:2000',
  strategy TEXT NOT NULL,
  autonomous BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS snapshots (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS trades (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  ticket TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (account_id, ticket)
);

CREATE TABLE IF NOT EXISTS agent_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_lines (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL,
  text TEXT NOT NULL,
  speak_now BOOLEAN NOT NULL DEFAULT FALSE,
  cue TEXT,
  market TEXT
);

CREATE INDEX IF NOT EXISTS agent_events_account_at ON agent_events (account_id, at);
CREATE INDEX IF NOT EXISTS voice_lines_account_at ON voice_lines (account_id, at);
