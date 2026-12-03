-- A shared ticket survives either account's deletion (#1861). The purge clears that seat's
-- account, profile and declarations before deleting accounts; the normal FK cascade still
-- removes tickets for callers that do not use the account-deletion purge.
-- joined_at remains the record that the online seat was occupied, even after anonymisation.
ALTER TABLE match_tickets ALTER COLUMN account_id DROP NOT NULL;
ALTER TABLE match_tickets ADD CONSTRAINT match_tickets_live_seat
  CHECK (account_id IS NOT NULL OR opponent_account_id IS NOT NULL);
