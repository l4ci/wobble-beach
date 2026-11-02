-- Independent authoritative guest revision, compared under the device lock during first adoption.
ALTER TABLE devices ADD COLUMN cloud_revision bigint NOT NULL DEFAULT 0;
CREATE INDEX account_snapshots_owner ON account_snapshots(account_id);
CREATE INDEX account_sessions_owner ON account_sessions(account_id);
