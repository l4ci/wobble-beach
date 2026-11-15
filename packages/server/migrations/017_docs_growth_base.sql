-- Growth baseline of a stored stats document (JSON {at,gold,xp,earned}, server time in epoch ms); NULL for other documents and for rows stored before this column. Growth limits are measured against it, never against the client's updated_at.
ALTER TABLE docs ADD COLUMN growth_base text;
