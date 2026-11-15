-- Server write time (epoch ms) of the stored account collection; NULL for rows written before this column. Growth limits on account writes measure elapsed time with it.
ALTER TABLE account_collections ADD COLUMN written_at bigint;
