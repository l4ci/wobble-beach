-- Weekend match extras (#1705) remain separate from base and streak awards.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','weekend','level','purchase','quest','achievement','tournament','held','preopen'));
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_ticket_sources;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_ticket_sources CHECK (source NOT IN ('match','afk','departure','streak','weekend','level') OR (ticket_id IS NOT NULL AND request_id IS NULL AND item_id IS NULL));
