-- Non-normal endings of online match tickets (#1078, slice 3): server checkpoints and deadlines. Additive: three nullable
-- columns and one partial index on match_tickets; no existing row, column or constraint changes, and 019 stays as released.
-- checkpoints: per seat its latest checkpoints [{tick, checksum, at}] (at most 32), `at` = server time (epoch ms) of arrival.
-- ends: per seat the facts of its verified log of an online ticket ({at, length, checksum, finished, end, trail, events}: the
--   checksum after every 30th tick and the state at every score change), so later confirmations are compared without
--   running the log again. The server settles only from states both seats confirmed (design note, section 9).
-- due_at: when an undecided online ticket with a log is decided (settled or void), whether or not a seat asks again.
-- The columns live in the ticket rows, so account deletion removes them with the tickets (the explicit purge of both seats).
ALTER TABLE match_tickets ADD COLUMN checkpoints jsonb, ADD COLUMN ends jsonb, ADD COLUMN due_at bigint;
CREATE INDEX match_tickets_due ON match_tickets(due_at) WHERE status = 'open' AND due_at IS NOT NULL;
