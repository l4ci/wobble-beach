-- Two admin reads grow with all players (#3171). Additive: a previous server neither writes nor reads what is new here.
-- The overview counts the documents of every account save. Parsing all saves on each read costs too much, so the count is a
-- generated column. Adding it rewrites account_collections under an exclusive lock.
CREATE FUNCTION account_document_count(body text) RETURNS integer
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  AS $$ SELECT count(*)::integer FROM json_array_elements(body::json) d WHERE d->>'body' IS NOT NULL $$;
ALTER TABLE account_collections ADD COLUMN document_count integer GENERATED ALWAYS AS (account_document_count(body)) STORED;
-- The visit statistics read every match start of 30 days. Building the index blocks writes to visit_events.
CREATE INDEX visit_events_match_start ON visit_events(at) INCLUDE (mode) WHERE kind = 'match-start';
