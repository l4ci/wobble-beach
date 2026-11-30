-- Issued numbers are permanent, but their account link is removed by the existing purge/replay path.
CREATE TABLE IF NOT EXISTS account_numbers (
 number integer PRIMARY KEY CHECK (number >= 1000),
 account_id uuid UNIQUE REFERENCES accounts(id) ON DELETE SET NULL
);

DO $$
BEGIN
 IF (SELECT count(*) FROM accounts a WHERE activated AND NOT EXISTS (SELECT 1 FROM account_numbers n WHERE n.account_id=a.id))
  > (SELECT count(*) FROM generate_series(1000,9999) n WHERE NOT EXISTS (SELECT 1 FROM account_numbers taken WHERE taken.number=n)) THEN
  RAISE EXCEPTION 'account numbers four-digit range exhausted during backfill';
 END IF;
END $$;

-- Shuffle both sides independently; registration order and account count cannot be read from a number.
WITH missing AS (
 SELECT a.id,row_number() OVER (ORDER BY random()) AS position FROM accounts a
 WHERE activated AND NOT EXISTS (SELECT 1 FROM account_numbers n WHERE n.account_id=a.id)
), free AS (
 SELECT n,row_number() OVER (ORDER BY random()) AS position FROM generate_series(1000,9999) n
 WHERE NOT EXISTS (SELECT 1 FROM account_numbers taken WHERE taken.number=n)
)
INSERT INTO account_numbers(number,account_id)
 SELECT free.n,missing.id FROM missing JOIN free USING(position);
