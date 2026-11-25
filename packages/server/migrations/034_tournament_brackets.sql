-- Server-issued tournament brackets (#1497, review of #1495). A signed-in player opens a bracket (format and size) before the first
-- match of a local tournament; every tournament ticket names it, and the podium of the winner's complete path books once per
-- bracket (the bracket row is the fence, the ledger's unique key on `tournament:<bracket id>` the last one).
--
-- Idempotent like 031: a table and a column added IF NOT EXISTS, the constraint it names itself dropped IF EXISTS, then added.
-- A ticket issued before this file has no bracket and can never be registered. `tournament_matches` (031) is superseded by the
-- bracket (a ticket belongs to one bracket, a bracket pays once): nothing reads or writes it any more, and this file does not drop
-- it, so a rollback of the code finds it as it was.
--
-- paid_at, paid_profile_id and final_ticket_id are set together, when the podium is booked: who was paid and for which final.
CREATE TABLE IF NOT EXISTS tournament_brackets (
  id text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  format text NOT NULL CHECK (format IN ('single','double')),
  players integer NOT NULL CHECK (players BETWEEN 3 AND 64),
  issued_at bigint NOT NULL,
  paid_at bigint,
  paid_profile_id text,
  final_ticket_id text,
  CONSTRAINT tournament_brackets_paid CHECK ((paid_at IS NULL) = (paid_profile_id IS NULL) AND (paid_at IS NULL) = (final_ticket_id IS NULL))
);
CREATE INDEX IF NOT EXISTS tournament_brackets_account ON tournament_brackets(account_id);

-- Only a tournament ticket names a bracket. No NOT NULL for tournament tickets: the ones issued before 034 have none.
ALTER TABLE match_tickets ADD COLUMN IF NOT EXISTS bracket_id text REFERENCES tournament_brackets(id) ON DELETE CASCADE;
ALTER TABLE match_tickets DROP CONSTRAINT IF EXISTS match_tickets_bracket_mode;
ALTER TABLE match_tickets ADD CONSTRAINT match_tickets_bracket_mode CHECK (bracket_id IS NULL OR mode = 'tournament');
CREATE INDEX IF NOT EXISTS match_tickets_bracket ON match_tickets(bracket_id) WHERE bracket_id IS NOT NULL;
