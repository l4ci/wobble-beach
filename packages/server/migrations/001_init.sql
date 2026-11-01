-- Device identity: only the hash of the bearer secret is stored, never the secret.
-- account_id is reserved for later account linking (several devices -> one account).
CREATE TABLE devices (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text NOT NULL UNIQUE,
  account_id  uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- One row per (device, doc key). body is the exact JSON text (text, not jsonb: jsonb reorders keys and
-- the LWW tie-break compares the JSON.stringify string). NULL body = tombstone, kept as a row.
-- seq is the pull cursor: strictly increasing per write, gaps allowed.
CREATE TABLE docs (
  device_id  uuid   NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  key        text   NOT NULL,
  body       text,
  updated_at bigint NOT NULL CHECK (updated_at >= 0),
  seq        bigserial NOT NULL,
  PRIMARY KEY (device_id, key)
);
CREATE INDEX docs_device_seq ON docs (device_id, seq);
