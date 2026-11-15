-- Growth baselines of the stats documents of an account collection (JSON object: document key -> {at,gold,xp,earned}); NULL for rows written before this column.
ALTER TABLE account_collections ADD COLUMN growth_base text;
