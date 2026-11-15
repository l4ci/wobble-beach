-- Server receive time (epoch ms) of the stored version of a document; NULL for rows stored before this column. Growth limits measure elapsed time with it, never with the client's updated_at.
ALTER TABLE docs ADD COLUMN received_at bigint;
