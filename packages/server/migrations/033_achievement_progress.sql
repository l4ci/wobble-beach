-- Achievement progress per (account, profile) (#1481, option A): the server pays an achievement tier only when its own facts
-- reach it, never on the statistics the client uploads. Numbered 033: 030 (#1408), 031 (#1346) and 032 (#1474) are reserved and
-- may land after this file; it only adds a table and two indexes, so it gives the same schema in any order with them.
-- counters: the server's own counters (the client's statistics fields that `COUNTED` reads plus the running streak, as JSON in
-- the client's stats shape), counted from every verified ticket settled since the baseline (before it: since the ticket existed).
-- counted_through, counted_through_id: the latest counted ticket in issue order (issue time, then id); an unsettled ticket of the
-- profile after it in that order breaks the streak.
-- baseline_*: frozen once by the cutover (#1347): the uploaded statistics, the inventory and the claimed tiers (`achClaims`) at
-- that moment. All four or none: NULL until the cutover, so before it nothing beyond the counters pays. Freezing resets the
-- counters, which from then on count on top of the baseline.
-- Rows leave with their account (explicit purge and ON DELETE CASCADE).
CREATE TABLE achievement_progress (
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 profile_id text NOT NULL,
 counters jsonb,
 counted_through bigint,
 counted_through_id text,
 baseline_stats jsonb,
 baseline_inventory jsonb,
 baseline_claims jsonb,
 baseline_at bigint,
 updated_at bigint NOT NULL,
 PRIMARY KEY (account_id, profile_id),
 CONSTRAINT achievement_progress_counters CHECK ((counters IS NULL) = (counted_through IS NULL) AND (counters IS NULL) = (counted_through_id IS NULL)),
 CONSTRAINT achievement_progress_baseline CHECK (
  (baseline_at IS NULL) = (baseline_stats IS NULL) AND (baseline_at IS NULL) = (baseline_inventory IS NULL) AND (baseline_at IS NULL) = (baseline_claims IS NULL))
);
-- The streak gap of a settlement reads the profile's tickets issued in a time range, on either seat.
CREATE INDEX match_tickets_profile_issued ON match_tickets(account_id, profile_id, issued_at);
CREATE INDEX match_tickets_opponent_profile_issued ON match_tickets(opponent_account_id, opponent_profile_id, issued_at) WHERE opponent_account_id IS NOT NULL;
