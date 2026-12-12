CREATE TABLE haruflow.planner (
  id smallint PRIMARY KEY CHECK (id = 1),
  revision bigint NOT NULL CHECK (revision >= 0),
  data json NOT NULL
);

CREATE TABLE haruflow.focus_preferences (
  block_id text NOT NULL,
  run_started_at bigint NOT NULL,
  preferences json NOT NULL,
  PRIMARY KEY (block_id, run_started_at)
);

CREATE TABLE haruflow.legacy_imports (
  fingerprint text PRIMARY KEY,
  payload json NOT NULL
);

CREATE TABLE haruflow.sqlite_import (
  id smallint PRIMARY KEY CHECK (id = 1),
  fingerprint text NOT NULL
);
