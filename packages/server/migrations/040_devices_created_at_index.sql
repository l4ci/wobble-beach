-- Index for the per-day device count of the admin dashboard (#1658): `devicesPerDay` and the 7- and 30-day totals of the
-- admin stats filter devices by created_at over the last 30 days; without an index each read scans the whole devices table.
-- Additive: one new index, no change to any table, row or constraint; an older image runs with it. The build holds a SHARE
-- lock on devices (writes wait) for its duration; the runner is transactional, so CONCURRENTLY is not possible. The deletion
-- journal is not touched.
CREATE INDEX IF NOT EXISTS devices_created_at_idx ON devices (created_at);
