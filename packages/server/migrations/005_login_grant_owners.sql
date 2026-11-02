-- An issuance reserves its identity; only confirmation activates the account.
-- Existing accounts have already been confirmed. An old ownerless link cannot
-- safely be matched against the external deletion journal after SQL restore.
ALTER TABLE accounts ADD COLUMN activated boolean NOT NULL DEFAULT true;
DELETE FROM account_login_grants WHERE account_id IS NULL OR auth_epoch IS NULL;
ALTER TABLE account_login_grants ALTER COLUMN account_id SET NOT NULL;
ALTER TABLE account_login_grants ALTER COLUMN auth_epoch SET NOT NULL;
