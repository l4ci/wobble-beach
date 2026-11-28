-- Index for the device count of the admin account list (#1631): the page query joins devices on account_id for at most one
-- page of accounts, and without an index it scans the whole devices table on every page. Numbered 038: 036 was reserved for
-- #1511, which closed without a migration. Additive: one new index, no change to any table, row or constraint; an older
-- image runs with it. The deletion journal is not touched.
CREATE INDEX IF NOT EXISTS devices_account_id_idx ON devices (account_id);
