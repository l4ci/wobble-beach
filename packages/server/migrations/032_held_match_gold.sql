-- Held match gold (#1445). Additive: a wider source check and one shape check; no row changes.
-- Numbered 032: 029 (#1409), 030 (#1408 server) and 031 (#1346) are taken by open work.
-- An online ticket that the suspicious-pair rule of #1339 holds (`heldPair` in ending-counts.ts) books no gold for either seat.
-- Each seat books one entry of source 'held' instead: ticket_id is the ticket, gold and XP are what the seat would have been
-- paid, and the balance row does not change. A reconciliation can so tell "held" from "missing". Paying it out later is
-- another issue; nothing reads the row yet (shadow ledger).
-- The source check is written with the FULL reserved list (#1346 plan: match, afk, departure, streak, level, purchase, quest,
-- achievement, tournament; held from #1445), the same list every migration from 029 on writes, so 029 to 032 give the same
-- check in any order.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','level','purchase','quest','achievement','tournament','held'));
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_held CHECK (source <> 'held' OR (ticket_id IS NOT NULL AND request_id IS NULL AND item_id IS NULL));
