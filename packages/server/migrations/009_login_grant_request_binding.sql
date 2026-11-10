-- A login link only completes in the browser that requested it. Pending links issued before
-- this change carry no binding and stay unredeemable through the route (it always sends one).
ALTER TABLE account_login_grants ADD COLUMN request_hash text;
