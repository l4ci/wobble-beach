-- Ratings, feedback and bug reports (#3096). Additive: one new table, no change to an existing one.
-- `id` is a random number the game makes for one message. `account_id` is set only for a message sent with the account; such rows
-- go with the account. No device key, address or match number has a column.
-- `replay` is the replay of a bug report as it was sent. `replay_bytes` stays when the limits did not allow to keep it.
-- Rows are deleted after 180 days by the hourly purge (src/feedback-store.ts).
CREATE TABLE feedback_messages (
 id uuid PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('feedback','bug')),
 rating smallint CHECK(rating BETWEEN 1 AND 5),
 body text NOT NULL CHECK(char_length(body) <= 1000),
 account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
 tech jsonb,
 replay json,
 replay_bytes integer NOT NULL DEFAULT 0,
 at timestamptz NOT NULL,
 CHECK(CASE kind WHEN 'bug' THEN rating IS NULL AND tech IS NOT NULL ELSE tech IS NULL AND replay IS NULL AND replay_bytes = 0 END)
);
CREATE INDEX feedback_messages_at ON feedback_messages(at DESC, id DESC);
CREATE INDEX feedback_messages_account ON feedback_messages(account_id) WHERE account_id IS NOT NULL;
