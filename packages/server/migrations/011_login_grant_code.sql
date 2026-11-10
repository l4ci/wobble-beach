-- A login grant also carries a 6-digit code. Only a keyed hash of the code is stored, next to the
-- link token hash, and every guess is counted on the grant row. Grants issued before this change
-- have no code and can only be completed through their link.
ALTER TABLE account_login_grants ADD COLUMN code_hash text;
ALTER TABLE account_login_grants ADD COLUMN code_attempts integer NOT NULL DEFAULT 0;
-- The code is redeemed through the browser binding, not through the link token.
CREATE INDEX account_login_grants_request_hash_idx ON account_login_grants (request_hash);
