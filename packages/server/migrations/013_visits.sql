-- Anonymous visits and funnel events. The visit id lives in page memory only; no account, device, address or user agent is stored.
-- Timestamps are epoch milliseconds from the server clock. Raw rows are deleted after 90 days, once their day has totals (014).
CREATE TABLE visits (
 id text PRIMARY KEY,
 started_at bigint NOT NULL,
 last_seen_at bigint NOT NULL,
 referrer_host text,
 landing_path text
);
CREATE INDEX visits_started_at ON visits(started_at);
CREATE TABLE visit_events (
 visit_id text NOT NULL,
 seq integer NOT NULL,
 at bigint NOT NULL,
 kind text NOT NULL CHECK(kind IN ('match-start','match-end','registered')),
 mode text CHECK(mode IN ('solo','2p','bots','tournament','online')),
 PRIMARY KEY(visit_id, seq)
);
CREATE INDEX visit_events_at ON visit_events(at);
