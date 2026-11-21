-- Server quests (#1341 slice 3, #1345), shadow like the ledger (024). Numbered 026: 025 is reserved for the shop slice (#1344).
-- quest_state holds one profile's quest state as the client's `QuestState` JSON (assignments, progress, receipts, pinned zone),
-- written only by the server from server time, the stored zone and inventory, verified tickets and its own visit event.
-- Nothing reads it yet; the client stays authoritative. Rows leave with their account (explicit purge and ON DELETE CASCADE).
CREATE TABLE quest_state (
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 profile_id text NOT NULL,
 state jsonb NOT NULL,
 updated_at bigint NOT NULL,
 PRIMARY KEY (account_id, profile_id)
);
-- A completed quest books its gold in the ledger once: source 'quest', ticket_id = the quest receipt (`quest:<instance id>`),
-- under the ledger's unique key (ticket_id, account_id, profile_id, source); ticket_id is never null for a quest, so that key
-- fences it. The check is recreated with every source: 024's, 'purchase' from 025 (#1344, which also recreates it) and 'quest'.
-- A quest row has no request or item, so it passes 025's shape checks (ticket sources, purchase).
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','level','purchase','quest'));
