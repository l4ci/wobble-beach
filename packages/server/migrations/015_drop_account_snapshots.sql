-- One online save per account (#936): the account keeps exactly the row in account_collections.
-- Drops every stored snapshot for good. Forward-only: an older image expects this table and cannot run after it.
DROP TABLE IF EXISTS account_snapshots;
