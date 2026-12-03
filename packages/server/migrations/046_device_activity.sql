-- No historical activity timestamp exists. Give every existing device a full inactivity grace period.
ALTER TABLE devices ADD COLUMN last_active_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX devices_guest_activity ON devices(last_active_at) WHERE account_id IS NULL;
