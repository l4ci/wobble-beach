-- Baseline of the reconciliation report (#1513, task T4 of the #1347 cutover plan). Numbered 035 (reserved): 034 is #1502, 036
-- #1511, 037 the cutover itself. Additive: one new table, no change to any existing table or row.
-- `economy-report --baseline` stores each synced profile's client values once, at the first run; the report later compares the
-- save's change since then with the ledger rows booked after `ledger_through` (the highest ledger entry id the baseline saw).
-- quest_receipts: the quest instance ids the save had claimed, ach_claims: the save's `achClaims`; both mark what the baseline
-- already paid. Rows leave with their account (ON DELETE CASCADE), so no file outside the database holds an account id.
CREATE TABLE economy_report_baselines (
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 profile_id text NOT NULL,
 gold bigint NOT NULL,
 xp bigint NOT NULL,
 inventory jsonb NOT NULL,
 gold_earned bigint NOT NULL,
 reward_level integer NOT NULL,
 quest_receipts jsonb NOT NULL,
 ach_claims jsonb NOT NULL,
 ledger_through bigint NOT NULL,
 taken_at bigint NOT NULL,
 PRIMARY KEY (account_id, profile_id)
);
