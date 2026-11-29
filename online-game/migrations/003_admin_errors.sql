CREATE TABLE commute_errors (
  id uuid PRIMARY KEY,
  request_id uuid,
  play_id uuid,
  run_id uuid,
  occurred_at timestamptz NOT NULL,
  action text NOT NULL,
  error_type text NOT NULL,
  error_code text,
  source text,
  reason text NOT NULL
);
CREATE INDEX commute_errors_at ON commute_errors (occurred_at DESC, id);
CREATE INDEX commute_errors_request ON commute_errors (request_id);
