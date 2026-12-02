-- The career ladder (#1725). Additive: one nullable column on match_tickets with its check, a wider ledger source check and the
-- shape check of the new source. Re-runnable as a script (IF NOT EXISTS, constraints dropped before they are added). No change
-- to any existing row; a ticket issued before this file has no career and books no career gold. The deletion journal is not touched.
-- The career opponent a bot ticket was admitted for: `{"id": <opponent id>, "next": <the profile's next opponent at issue>}`.
ALTER TABLE match_tickets ADD COLUMN IF NOT EXISTS career jsonb;
ALTER TABLE match_tickets DROP CONSTRAINT IF EXISTS match_tickets_career_mode;
-- COALESCE: a missing key reads as NULL, which a CHECK would let pass.
ALTER TABLE match_tickets ADD CONSTRAINT match_tickets_career_mode CHECK (career IS NULL OR COALESCE(mode = 'bot' AND event IS NULL AND bracket_id IS NULL
  AND profile_id IS NOT NULL AND jsonb_typeof(career) = 'object' AND jsonb_typeof(career->'id') = 'string' AND jsonb_typeof(career->'next') = 'boolean', false));
-- The ledger source `career`: the full list of 043 plus career (`LEDGER_SOURCES` in packages/server/src/ledger.ts).
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','weekend','level','purchase','quest','achievement','tournament','held','preopen','referral','career'));
-- One first-win row per opponent and profile: receipt `career:<opponent id>` as ticket_id (the unique key pays it once per account
-- and profile), no request id, positive gold, no XP, no item.
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_career;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_career CHECK (source <> 'career' OR (ticket_id IS NOT NULL AND ticket_id LIKE 'career:%' AND request_id IS NULL AND item_id IS NULL AND gold > 0 AND xp = 0));
