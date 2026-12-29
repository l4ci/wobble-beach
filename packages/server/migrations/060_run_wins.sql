-- Won matches of the Bonus Run (#3101). The server counts them in counters.secret.runwins from #3099 on; the Bonus Run is public
-- since version 0.39.0, so the wins between the two are only in the settled tickets. This sets the number of each profile from
-- them. It sets and never adds: a win the server counted already is one of these tickets, so a second run gives the same rows.
-- A server from before #3101 drops the number when it counts a match, so docs/deploy.md runs this file once more after such a server.
-- Counted is what a settlement counts: a settled ticket of a run match on the profile's seat, won and not given up, and not issued
-- before the open economy epoch (`issuedBeforeOpening`). A held seat cannot occur: only online pairs hold one, and a run match is
-- a bot match with one seat. Tickets are never cleaned up, so every match since 0.39.0 is still here.
-- A profile without counters starts them as a run match does: counted_through 0 with an empty id, where no streak can break.
INSERT INTO achievement_progress AS p (account_id, profile_id, counters, counted_through, counted_through_id, updated_at)
SELECT t.account_id, t.profile_id, jsonb_build_object('secret', jsonb_build_object('runwins', count(*))), 0, '', max(r.verified_at)
  FROM match_tickets t JOIN match_results r ON r.ticket_id = t.id
 WHERE t.mode = 'bot' AND t.status = 'settled' AND t.rules->'run' IS NOT NULL AND t.profile_id IS NOT NULL
   AND r.winner = 0 AND r.result->>'ending' IS DISTINCT FROM 'giveup'
   AND NOT EXISTS (SELECT 1 FROM economy_epochs e WHERE e.closed_at IS NULL AND t.issued_at < e.opened_at)
 GROUP BY t.account_id, t.profile_id
ON CONFLICT (account_id, profile_id) DO UPDATE SET
  counters = COALESCE(p.counters, '{}') || jsonb_build_object('secret', COALESCE(p.counters->'secret', '{}') || (EXCLUDED.counters->'secret')),
  counted_through = COALESCE(p.counted_through, EXCLUDED.counted_through),
  counted_through_id = COALESCE(p.counted_through_id, EXCLUDED.counted_through_id);
