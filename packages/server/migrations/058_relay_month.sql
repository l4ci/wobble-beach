-- Estimated traffic of Cloudflare's relay per month (#3004). Additive: one new table, no change to an existing one.
-- Totals only, one row a month: no account, address, room, device or match. Relay access is stopped in a month when
-- estimated_bytes >= limit_bytes; the API writes both, so a reader needs nothing else.
CREATE TABLE relay_month (
 month text PRIMARY KEY CHECK(month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 estimated_bytes bigint NOT NULL CHECK(estimated_bytes >= 0),
 limit_bytes bigint NOT NULL CHECK(limit_bytes > 0)
);
