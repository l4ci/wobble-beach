-- Size of each shared replay body, so the total can be capped without scanning the jsonb bodies.
ALTER TABLE shared_replays ADD COLUMN bytes integer NOT NULL DEFAULT 0;
UPDATE shared_replays SET bytes = octet_length(body::text);
