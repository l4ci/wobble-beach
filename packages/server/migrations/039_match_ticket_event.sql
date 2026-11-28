-- The weekly event a match ticket was admitted to (#1586): the issue route stores the event running at server time when the
-- request names it and its rules are exactly that event's; the event quest W15 counts only such a ticket. Bot and online
-- tickets only. Additive and idempotent: one nullable column and its check, no change to any existing row. A ticket issued
-- before this file has no event and counts for no event quest; an older image ignores the column. The deletion journal is
-- not touched.
ALTER TABLE match_tickets ADD COLUMN IF NOT EXISTS event jsonb;
ALTER TABLE match_tickets DROP CONSTRAINT IF EXISTS match_tickets_event_mode;
ALTER TABLE match_tickets ADD CONSTRAINT match_tickets_event_mode CHECK (event IS NULL OR mode IN ('bot', 'online'));
