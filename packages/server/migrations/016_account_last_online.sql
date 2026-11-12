-- When an account was last in use, and the last-online value of its previous visit. NULL until first set.
-- Both live on the account row, so deleting the account deletes them. The deletion journal never holds them.
ALTER TABLE accounts ADD COLUMN last_online_at timestamptz, ADD COLUMN previous_visit_at timestamptz;
