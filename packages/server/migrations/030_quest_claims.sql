-- Quest claims in the shadow ledger (#1408 AC-5). Numbered 030 (reserved for the #1408 server part): 029 and 031 to 033 are on
-- main before it, so production applies this file after 033, while a fresh database applies it between 029 and 031. Every
-- statement gives the same schema in both orders: it touches only the source check, which 029 and 031 to 033 write identically,
-- and the quest shape check, which no other migration touches (dropped IF EXISTS, then added). No row changes.
--
-- A finished quest waits for its claim: the "finished, not claimed" state is the quest at its target without a receipt in the
-- profile's `quest_state` JSON (026); the claim sets the receipt there and books one entry of source 'quest': ticket_id is the
-- receipt `quest:<instance id>` (profile, period and slot), so the unique key (ticket_id, account_id, profile_id, source) pays a
-- quest once; request_id is the client's request id (unique per account, 025's index). 026 demanded request_id IS NULL, as the
-- settlement booked quests without a request; such rows stay valid (request_id NULL), a claim row carries its request id.
-- Positive gold from the server's own quest state, no XP, no item.
--
-- The source check is written with the FULL reserved list (match, afk, departure, streak, level, purchase, quest, achievement,
-- tournament, held), the same list 029 and 031 to 033 write. `LEDGER_SOURCES` in packages/server/src/ledger.ts holds the same list.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','level','purchase','quest','achievement','tournament','held'));
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_quest;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_quest CHECK (source <> 'quest' OR (ticket_id IS NOT NULL AND item_id IS NULL AND gold > 0 AND xp = 0));
