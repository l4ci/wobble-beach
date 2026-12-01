-- Invite friends (#1703). Additive: two new tables, two nullable columns on devices, a wider ledger source check and the
-- shape check of the new source. Re-runnable as a script (IF NOT EXISTS, constraints dropped before they are added).
--
-- referral_codes: one invite code per account, minted on its first read. The code is never reused: a deleted account's code
-- stays with account_id NULL (the purge sets it, the foreign key does the same), so it no longer resolves.
CREATE TABLE IF NOT EXISTS referral_codes (
 code text PRIMARY KEY CONSTRAINT referral_codes_format CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
 account_id uuid UNIQUE REFERENCES accounts(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
-- referrals: one row per invited account, written in the transaction that links the account's first device. The invitee keeps
-- at most one (UNIQUE); a deleted invitee leaves the inviter's row without the account (SET NULL: never paid, name gone); a
-- deleted inviter takes its rows along (CASCADE). Times are epoch milliseconds (bigint).
CREATE TABLE IF NOT EXISTS referrals (
 id bigserial PRIMARY KEY,
 inviter_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 invitee_account_id uuid UNIQUE REFERENCES accounts(id) ON DELETE SET NULL,
 bound_at bigint NOT NULL,
 paid_at bigint,
 seen_at bigint,
 CONSTRAINT referrals_not_self CHECK (inviter_account_id <> invitee_account_id)
);
CREATE INDEX IF NOT EXISTS referrals_inviter ON referrals(inviter_account_id, id);
-- The first unexpired code a guest device was sent and the server time it arrived; cleared when the device joins an account.
ALTER TABLE devices ADD COLUMN IF NOT EXISTS referral_code text REFERENCES referral_codes(code), ADD COLUMN IF NOT EXISTS referral_at bigint;
ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_referral_together;
ALTER TABLE devices ADD CONSTRAINT devices_referral_together CHECK ((referral_code IS NULL) = (referral_at IS NULL));
-- The ledger source `referral`: the full list of 042 plus referral (`LEDGER_SOURCES` in packages/server/src/ledger.ts).
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_source_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('match','afk','departure','streak','weekend','level','purchase','quest','achievement','tournament','held','preopen','referral'));
-- One reward row per side: receipt `referral:<id>` as ticket_id (the unique key pays it once per account and profile), request id
-- `referral/<id>` (025's index: once per account), positive gold, no XP, no item.
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_referral;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_referral CHECK (source <> 'referral' OR (ticket_id IS NOT NULL AND request_id IS NOT NULL AND ticket_id LIKE 'referral:%' AND request_id = 'referral/' || substr(ticket_id, 10) AND item_id IS NULL AND gold > 0 AND xp = 0));
