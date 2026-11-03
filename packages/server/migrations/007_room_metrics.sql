-- Additive server telemetry. No player identifiers or save contents.
CREATE TABLE room_metric_runs (
 id text PRIMARY KEY,
 started_at bigint NOT NULL,
 watermark bigint NOT NULL,
 closed boolean NOT NULL
);
CREATE INDEX room_metric_runs_started ON room_metric_runs(started_at,id);
CREATE INDEX room_metric_runs_watermark ON room_metric_runs(watermark);
CREATE TABLE room_metric_events (
 id text PRIMARY KEY,
 at bigint NOT NULL,
 kind text NOT NULL CHECK(kind IN ('code','quick'))
);
CREATE INDEX room_metric_events_at ON room_metric_events(at);
-- One conservative coalesced permanent gap per run. A later successful flush cannot erase it.
CREATE TABLE room_metric_gaps (
 run_id text PRIMARY KEY REFERENCES room_metric_runs(id),
 from_at bigint NOT NULL,
 to_at bigint NOT NULL CHECK(to_at>from_at)
);
