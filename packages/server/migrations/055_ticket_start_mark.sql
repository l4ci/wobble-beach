-- The start mark of a local match ticket (#2706). Additive: one nullable column, no change to an existing row.
-- `started_at` is the server time (ms) of the client's first report that the ticket's match started; null before it, for
-- online tickets and for every ticket of a client from before #2706. An open ticket without it may be released: it then closes
-- `void` with reason `released` (the reason column is free text), which counts neither as a hidden loss nor as a streak gap.
ALTER TABLE match_tickets ADD COLUMN IF NOT EXISTS started_at bigint;
