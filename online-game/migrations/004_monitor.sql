CREATE TABLE commute_monitor_runs (
  run_key text PRIMARY KEY,
  sequence bigint GENERATED ALWAYS AS IDENTITY,
  source text NOT NULL CHECK (source IN ('manual','scheduled')),
  attempted_at timestamptz NOT NULL,
  finished_at timestamptz,
  result jsonb
);
CREATE INDEX commute_monitor_runs_recent ON commute_monitor_runs (attempted_at DESC, sequence DESC);

CREATE TABLE commute_monitor_issues (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('aggregate','errors','server')),
  scope text NOT NULL DEFAULT '',
  first_at timestamptz NOT NULL,
  last_at timestamptz NOT NULL,
  detections integer NOT NULL DEFAULT 1,
  evidence jsonb NOT NULL,
  acknowledged_at timestamptz,
  resolved_at timestamptz
);
CREATE UNIQUE INDEX commute_monitor_issue_open ON commute_monitor_issues (kind,scope) WHERE resolved_at IS NULL;
CREATE INDEX commute_monitor_issue_recent ON commute_monitor_issues (last_at DESC);

CREATE TABLE commute_monitor_receipts (
  event_key text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('heartbeat','probe','outage','recovery','discord','sheets')),
  status text NOT NULL CHECK (status IN ('success','failed','disabled')),
  occurred_at timestamptz NOT NULL
);
CREATE INDEX commute_monitor_receipts_recent ON commute_monitor_receipts (kind, occurred_at DESC);
