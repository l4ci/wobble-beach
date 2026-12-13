-- A failed closing rolls back its result and economy effects. Its separate retry-budget transaction parks it after the
-- existing limit (#2364), preserving the evidence for operator recovery across requests and server restarts.
ALTER TABLE match_tickets
  ADD COLUMN settlement_failures integer NOT NULL DEFAULT 0 CHECK (settlement_failures >= 0),
  ADD COLUMN settlement_fault_code text,
  ADD COLUMN settlement_parked_at bigint;
