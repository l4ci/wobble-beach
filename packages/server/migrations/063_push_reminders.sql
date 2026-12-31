-- Reminders (#3211). Additive: two columns on the push table, no change to existing data. `reminded_at`: when the device last
-- got a reminder (at most one a day). `reminded`: per reminder type the season, version or playtest it was last told of, so
-- each goes out once, also across a restart. Both go with the row (sign-out, account deletion).
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS reminded_at bigint;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS reminded jsonb NOT NULL DEFAULT '{}';
