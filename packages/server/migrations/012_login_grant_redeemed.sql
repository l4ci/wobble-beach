-- Redeeming a login link deletes its grant. If the response with the session cookie is lost, the
-- browser has no session and a retry of the same link would be refused. This row remembers a
-- redeemed link for a short window, bound to the browser that redeemed it (request_hash) and to the
-- session it created. A retry from that browser in the window gets a new session while that one lives.
CREATE TABLE account_redeemed_grants (
 token_hash text PRIMARY KEY, request_hash text NOT NULL,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 session_hash text NOT NULL, expires_at bigint NOT NULL
);
CREATE INDEX account_redeemed_expiry ON account_redeemed_grants(expires_at);
