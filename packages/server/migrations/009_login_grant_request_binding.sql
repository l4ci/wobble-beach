-- A login link only completes in the browser that requested it. Grants issued before this
-- change carry no binding and could never be redeemed through the route; drop them.
ALTER TABLE account_login_grants ADD COLUMN request_hash text;
DELETE FROM account_login_grants WHERE request_hash IS NULL;
ALTER TABLE account_login_grants ALTER COLUMN request_hash SET NOT NULL;
