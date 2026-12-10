-- One flat first completed bot/online win bonus per profile (#2165). The existing receipt unique key pays it once,
-- including concurrent winning tickets. A selected guest receipt books zero gold metadata; opening receipts also remain
-- in the frozen baseline. Zero receipts change neither balances nor the paid economy revision.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','weekend','level','purchase','quest','achievement','tournament','held','preopen','referral','career','first-win'));
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_first_win;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_first_win CHECK (source <> 'first-win' OR (ticket_id IS NOT NULL AND ticket_id = 'first-win' AND request_id IS NULL AND item_id IS NULL AND gold IN (0,100) AND xp = 0));
