-- Anonymous daily counts of online connection outcomes (#2581). Additive: one new table, no change to an existing one.
-- Only counts: no row per event, no timestamp finer than the UTC day, no address, room code, account, device or user agent.
-- `key` is a failure reason (kind 'failure') or the path in use (kind 'success'); the server writes only values of its closed
-- sets, so a day holds at most (reasons + paths) x buckets rows. Rows older than 30 days are deleted by the writer.
CREATE TABLE connect_outcome_daily (
 day text NOT NULL CHECK(day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 kind text NOT NULL CHECK(kind IN ('failure','success')),
 key text NOT NULL CHECK(char_length(key) BETWEEN 1 AND 24),
 bucket text NOT NULL CHECK(bucket IN ('lt1s','1-3s','3-10s','10-30s','ge30s')),
 count bigint NOT NULL CHECK(count > 0),
 PRIMARY KEY(day, kind, key, bucket)
);
