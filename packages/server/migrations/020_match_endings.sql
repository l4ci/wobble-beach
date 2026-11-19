-- Non-normal endings of online match tickets (#1078, slice 3): server checkpoints and deadlines. Additive: four nullable
-- columns and one partial index on match_tickets; no existing row, column or constraint changes, and 019 stays as released.
-- Rule: the complete log wins (design note 2026-11-15, section 9).
-- checkpoints: per seat its latest checkpoints [{tick, digest, at}] (at most 32): `digest` the 128-bit link of the input
--   digest chain after `tick` frames, `at` the server time (epoch ms) of arrival.
-- ends: per seat the facts of its verified log of an online ticket ({at, length, checksum, finished, end, trail, chain,
--   events}: the state checksum and the chain link after every 30th tick, the state at every score change), so later
--   decisions never run the log again.
-- mutual: {tick, digest}, the highest state both seats confirmed alike; only ever raised, so later checkpoints cannot remove it.
-- due_at: when an undecided online ticket with a log is decided (settled or void), whether or not a seat asks again.
-- The columns live in the ticket rows, so account deletion removes them with the tickets (the explicit purge of both seats).
ALTER TABLE match_tickets ADD COLUMN checkpoints jsonb, ADD COLUMN ends jsonb, ADD COLUMN mutual jsonb, ADD COLUMN due_at bigint;
CREATE INDEX match_tickets_due ON match_tickets(due_at) WHERE status = 'open' AND due_at IS NOT NULL;
