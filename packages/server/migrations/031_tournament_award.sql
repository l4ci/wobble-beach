-- Side-correct local tickets and the tournament podium (#1346 slice 3, T6). Numbered 031 (reserved by the #1346 plan): 029, 032
-- and 033 are on main before it, so production applies this file after them, while a fresh database applies it between 029 and
-- 032. Every statement gives the same schema in both orders: it touches only constraints it names itself (dropped IF EXISTS,
-- then added) and one new table; 032 and 033 do not touch any of them except the source check, which all write identically.
--
-- 1. Local two-player and tournament tickets name the profile of each side (`profiles` of the ticket request). A profile of the
--    issuing account on side 1 is stored as seat 1 of that same account: opponent_account_id = account_id, opponent_profile_id
--    and the opponent_declared_* claim. Then every per-seat reader (ledger, quests, achievement progress) books side 1 as it is.
--    019 forbade both (an online-only opponent, never the own account); the two checks are replaced by named ones that keep the
--    online rule and allow exactly this local case. 019's third check (seat 1 and its claim together) stays as it is.
ALTER TABLE match_tickets DROP CONSTRAINT IF EXISTS match_tickets_check;
ALTER TABLE match_tickets DROP CONSTRAINT IF EXISTS match_tickets_check1;
ALTER TABLE match_tickets DROP CONSTRAINT IF EXISTS match_tickets_opponent_other;
ALTER TABLE match_tickets DROP CONSTRAINT IF EXISTS match_tickets_local_seat;
-- Online: the opponent is always another account (unchanged).
ALTER TABLE match_tickets ADD CONSTRAINT match_tickets_opponent_other CHECK (mode <> 'online' OR opponent_account_id IS NULL OR opponent_account_id <> account_id);
-- Local: no seat 1, or (two-player, tournament) a second profile of the issuing account, never the profile of side 0.
ALTER TABLE match_tickets ADD CONSTRAINT match_tickets_local_seat CHECK (mode = 'online' OR opponent_account_id IS NULL
  OR (mode IN ('2p','tournament') AND opponent_account_id = account_id AND opponent_profile_id IS NOT NULL AND opponent_profile_id IS DISTINCT FROM profile_id));

-- 2. The source check, written with the FULL reserved list like 029 and 032 (match, afk, departure, streak, level, purchase,
--    quest, achievement, tournament, held), so any order of 029 to 033 gives the same check. `LEDGER_SOURCES` holds the same list.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','level','purchase','quest','achievement','tournament','held'));
-- A podium entry: ticket_id is the receipt `tournament:<final ticket id>`, so the unique key pays a bracket once; positive gold,
-- no XP, no request, no item.
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_tournament;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_tournament CHECK (source <> 'tournament' OR (ticket_id IS NOT NULL AND request_id IS NULL AND item_id IS NULL AND gold > 0 AND xp = 0));

-- 3. Which tickets a booked podium used: each ticket counts towards one registration only, so the same won matches cannot pay a
--    second bracket. Rows leave with their ticket (and so with the account).
CREATE TABLE IF NOT EXISTS tournament_matches (
 ticket_id text PRIMARY KEY REFERENCES match_tickets(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 receipt text NOT NULL,
 registered_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS tournament_matches_receipt ON tournament_matches(account_id, receipt);
