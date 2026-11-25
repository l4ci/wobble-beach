-- The economy cutover (#1347 plan T1, #1518): epochs, the opening of each synced profile, and the ledger source 'preopen'.
-- Additive: two new tables, the source check widened by 'preopen' and one shape check; no existing row changes.
-- Numbered 037 (reserved on #1347): 035 is the report baseline (T4), 036 the set route (#1511).
--
-- economy_epochs: one row per cutover. The API opens epoch 1 at boot when ECONOMY_LIVE=1 and no epoch exists, in one transaction
-- (economy-cutover.ts). boundary_id is the highest ledger_entries.id at the opening: the economy read is the opening plus the
-- rows after it, except 'held' and 'preopen'. closed_at serves the rollback (T6). At most one epoch is open.
--
-- economy_openings: per (account, profile, epoch) the synced save's gold, XP, items and reward counters at the opening,
-- unchanged and marked 'unverified'. Written once; a profile deleted from the save and uploaded again keeps it. The rows go
-- with their account (ON DELETE CASCADE). written_through_id serves the rollback's write-back (T6).
--
-- 'preopen': a ticket issued before the opening and settled after books one row per seat with the gold and XP it would have
-- paid. The pre-cutover client already paid it, so it counts nowhere, like 'held' (032). The source check is written with the
-- FULL reserved list (match, afk, departure, streak, level, purchase, quest, achievement, tournament, held, preopen), the same
-- list every later migration that recreates it must write.
--
-- Idempotent: tables and the index IF NOT EXISTS, each constraint dropped IF EXISTS before it is added.
CREATE TABLE IF NOT EXISTS economy_epochs (
  epoch integer PRIMARY KEY CHECK (epoch >= 1),
  opened_at bigint NOT NULL,
  closed_at bigint,
  boundary_id bigint NOT NULL CHECK (boundary_id >= 0),
  CONSTRAINT economy_epochs_closed CHECK (closed_at IS NULL OR closed_at >= opened_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS economy_epochs_one_open ON economy_epochs ((closed_at IS NULL)) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS economy_openings (
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  profile_id text NOT NULL,
  epoch integer NOT NULL REFERENCES economy_epochs(epoch),
  gold bigint NOT NULL,
  xp bigint NOT NULL CHECK (xp >= 0),
  owned jsonb NOT NULL CHECK (jsonb_typeof(owned) = 'array'),
  gold_earned bigint NOT NULL CHECK (gold_earned >= 0),
  reward_streak bigint NOT NULL CHECK (reward_streak >= 0),
  reward_level integer NOT NULL CHECK (reward_level >= 0),
  provenance text NOT NULL CHECK (provenance = 'unverified'),
  opened_at bigint NOT NULL,
  written_through_id bigint,
  PRIMARY KEY (account_id, profile_id, epoch)
);

ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','level','purchase','quest','achievement','tournament','held','preopen'));
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_preopen;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_preopen CHECK (source <> 'preopen' OR (ticket_id IS NOT NULL AND request_id IS NULL AND item_id IS NULL));
