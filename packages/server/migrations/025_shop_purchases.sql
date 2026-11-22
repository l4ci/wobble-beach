-- Shop purchases in the shadow ledger (#1341 slice 2, #1344). Numbered 025: 024 is the ledger, 026 is reserved for the quest
-- slice (#1345). Additive: two nullable columns, a wider source check, two shape checks and two partial unique indexes.
-- A purchase is an entry of source 'purchase' with minus the price as gold; it names the client's request id and the item, and no
-- ticket. Ticket sources keep requiring their ticket, so the existing unique key (ticket, account, profile, source) still
-- fences every ticket booking.
ALTER TABLE ledger_entries ALTER COLUMN ticket_id DROP NOT NULL;
ALTER TABLE ledger_entries ADD COLUMN request_id text, ADD COLUMN item_id text;
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','level','purchase'));
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_ticket_sources CHECK (source NOT IN ('match','afk','departure','streak','level') OR (ticket_id IS NOT NULL AND request_id IS NULL AND item_id IS NULL));
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_purchase CHECK (source <> 'purchase' OR (ticket_id IS NULL AND request_id IS NOT NULL AND item_id IS NOT NULL AND gold < 0 AND xp = 0));
-- One booking per request id of an account (idempotency), and one purchase per item and profile (never charged twice).
CREATE UNIQUE INDEX ledger_entries_request ON ledger_entries(account_id, request_id) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX ledger_entries_purchased_item ON ledger_entries(account_id, profile_id, item_id) WHERE source = 'purchase';
