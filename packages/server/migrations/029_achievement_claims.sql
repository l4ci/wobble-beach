-- Achievement claims in the shadow ledger (#1409). Numbered 029: 027 and 028 are milestone/M02's (the release brings them to main
-- first), 030 is reserved for the #1408 server part, 031 for #1346. Additive: a wider source check and one shape check.
-- A claim is an entry of source 'achievement': ticket_id is the receipt `achievement:<id>:<tier>`, so the unique key
-- (ticket_id, account_id, profile_id, source) pays a tier once; request_id is the client's request id (unique per account,
-- 025's index); positive gold from the shared tier table, no XP, no item.
-- The source check is written with the FULL reserved list (#1346 plan: match, afk, departure, streak, level, purchase, quest,
-- achievement, tournament; held from #1445), the same list every later migration that recreates it writes, so 029 to 032
-- give the same check in any order. `LEDGER_SOURCES` in packages/server/src/ledger.ts holds the same list.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','level','purchase','quest','achievement','tournament','held'));
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_achievement CHECK (source <> 'achievement' OR (ticket_id IS NOT NULL AND request_id IS NOT NULL AND item_id IS NULL AND gold > 0 AND xp = 0));
