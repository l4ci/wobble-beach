-- Historical activation times were not recorded. Leave those rows unknown.
ALTER TABLE accounts ADD COLUMN created_at timestamptz;
ALTER TABLE accounts ALTER COLUMN created_at SET DEFAULT clock_timestamp();
