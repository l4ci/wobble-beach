-- Ranked tickets (#1330). Additive: one column on match_tickets; no existing row, column or constraint changes.
-- ranked: the ticket was issued by the server's ranked queue (both seats proved their account with a pass first). Only the
--   server's own queue sets it; the HTTP issue route always writes false, and the HTTP join route never binds a ranked ticket.
--   Existing rows are unranked.
ALTER TABLE match_tickets ADD COLUMN ranked boolean NOT NULL DEFAULT false;
