-- Non-normal endings of online match tickets (#1078, slice 3): evidence, presence and deadlines. Additive: ten nullable
-- columns and one partial index on match_tickets; no existing row, column or constraint changes, and 019 stays as released.
-- Rule: the approved design in section 9 of the design note 2026-11-15 (decision table 9.4).
-- checkpoints: per seat its latest checkpoints [{tick, digest, at}] (at most 32): `digest` the 128-bit link of the input
--   digest chain after `tick` frames, `at` the server time (epoch ms) of arrival.
-- ends: per seat the facts of its verified log of an online ticket ({at, length, checksum, finished, end, trail, chain,
--   events}: `at` its receipt time, the state checksum and the chain link after every 30th tick, the state at every score
--   change), so later decisions never run the log again.
-- mutual: {tick, digest}, the highest state both seats confirmed alike; only ever raised, so later checkpoints cannot remove it.
-- due_at: when an open online ticket with evidence must be looked at again (the sweep).
-- joined_at: when seat 1 joined (epoch ms); the wall-clock bound of checkpoints and logs counts from it.
-- seen: per seat the server time of its last request on the ticket (checkpoint, log receipt, status read; refused ones too).
-- received: per seat the receipt markers [{id, at, length}] of logs in verification, one per request (at most 8).
-- diverged: {tick, at, firstSeat}, the lowest tick at which the seats committed different links, or null.
-- closing: {rule, tail, seen, outlasted, diverged}, what closed the ticket; slice 4 counts it per account and per pair.
-- evidence_at: when the ticket first held evidence (a log, a marker, a divergence); written once, the 10-minute cap counts from it.
-- The columns live in the ticket rows, so account deletion removes them with the tickets (the explicit purge of both seats).
ALTER TABLE match_tickets ADD COLUMN checkpoints jsonb, ADD COLUMN ends jsonb, ADD COLUMN mutual jsonb, ADD COLUMN due_at bigint,
  ADD COLUMN joined_at bigint, ADD COLUMN seen jsonb, ADD COLUMN received jsonb, ADD COLUMN diverged jsonb, ADD COLUMN closing jsonb, ADD COLUMN evidence_at bigint;
CREATE INDEX match_tickets_due ON match_tickets(due_at) WHERE status = 'open' AND due_at IS NOT NULL;
