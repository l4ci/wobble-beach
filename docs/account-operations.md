# Account operations and recovery

[Documentation](README.md) · [Project start and commands](../README.md)

## Mail delivery

The SMTP adapter needs `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` (see `deploy/.env.example`). Port 587 uses mandatory STARTTLS, port 465 implicit TLS; certificate checks stay on. Without mail configuration, guest play and the device mirror of the guest state work; the account service reports itself unavailable. Secrets live only in the deployment environment; never copy tokens, links or credentials into operations logs.

Example for [Resend SMTP](https://resend.com/docs/send-with-smtp) after the domain is verified: `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_SECURE=0`, `SMTP_USER=resend`, `SMTP_FROM="Wobble Beach <login@wobble-beach.gg>"`. This was tested from Eve; port 465 was not reachable there. `SMTP_PASS` is a dedicated API key with **Sending access**, limited to the verified domain. Put the key only in the server environment, never in the repository.

On Eve the API container gets the SMTP variables from `/srv/wobble-beach/repo/deploy/.env` through the repository compose; compose paths, mode 600 and the no-expanded-config rule are in the production section of `AGENTS.md`.

Before going live with the real provider, check connection and authentication, send a test mail to your own mailbox and confirm the link in a second browser. A passing SMTP check proves neither sender approval nor delivery, and an accepted test mail does not prove inbox arrival: check the full sign-in flow after deployment. Repository tests use a local SMTP receiver; production delivery is **not verified** without the real configuration.

## Interrupted save choice

After a failed save choice, keep the affected device's browser storage. Before the server request the device stores both candidates as a pending choice in the local account store. A partly removed guest copy or failed local finish does not delete them; after reload and sign-in the conflict shows again. New local game results are kept there too. Only a successful finish removes the pending choice and the discarded state. The server keeps no backup.

If several tabs share one pending choice, a rejected server request does not remove its candidates: another request may already have succeeded. A write from a tab with stale state is rejected during recovery; reload the current state before playing on. Sign-out is refused before the server request while a choice is pending; finish the choice first. If the server session ends by itself (401), the pending choice stays on the device and shows again after the next sign-in. When the cloud locks (account deletion or server response 410), the current local state is first restored from the pending choice; only the other candidate is lost. If the restore fails, the pending choice stays for another try.

The pending choice is an optional extra field in version 1 of the local account store, so existing data needs no migration. Older builds ignore the field and offer no recovery; do not roll back to an older build while a choice is pending.

## Counting requests per session

Since #1655 the API request log (format in `docs/deploy.md`) has two fields: `session`, 10 hex digits of an HMAC-SHA256 of the session, and `build`, the client's build ID. Requests without a signed-in session have no `session`; a missing or invalid header means no `build`. The HMAC key is new on each API process start and never stored, so equal values mean the same session only within one container run; after a restart or re-creation the value changes. Compare counts only within one run. The value reveals neither session nor account.

```sh
# Save polls (current and previous prefix, /v4 and /v3) per session and build in the chosen time window; counts, session and build only.
docker compose -f /srv/wobble-beach/repo/deploy/docker-compose.yml logs --no-log-prefix --since 2026-12-01T20:00:00Z --until 2026-12-01T20:01:00Z api \
  | grep '"event":"request"' | grep -E '"route":"/v[34]/account/saves/poll"' \
  | jq -r '[.session // "-", .build // "-"] | join(" ")' | sort | uniq -c | sort -rn | head
```

The line has no timestamp; only `--since` and `--until` set the window (example: one minute). Without both, the command counts the whole log since container start. Rejected requests (429) of a signed-in session also carry its `session` value.

## Separate deletion journal and restore

The API container needs `DELETION_JOURNAL_PATH` on its own persistent volume; the example compose mounts `deletions` at `/var/lib/wobble-deletions`, apart from `pgdata`. The journal holds only internal account IDs and revoked device token hashes, no emails or saves. A deletion intent is appended and `fsync`ed before the database deletion. On start the current journal is re-applied before cloud/auth become reachable. The replay removes the same account data as account deletion, including the shadow ledger for gold and XP (`ledger_entries`, `ledger_balances`). Shared match tickets stay for the other account with the deleted seat anonymized; tickets with no other account are deleted with their result (see `docs/accounts.md`).

Once, at the first controlled setup, before cloud/auth are enabled:

```sh
docker compose -f deploy/docker-compose.yml build api
docker compose -f deploy/docker-compose.yml run --rm --no-deps api node dist/journal-init.mjs
# If the API already runs with the cloud locked: restart it after a successful setup.
docker compose -f deploy/docker-compose.yml restart api
```

The init command never overwrites a file, and later starts never create a missing journal. With a missing, unreadable or damaged journal, cloud/auth stay locked; local play works. Liveness alone does not confirm cloud readiness; `GET /api/healthz` reports it as `"cloud":false` (see `docs/deploy.md`). The API log names the lock reason once per event: `cloud and accounts locked at start: …` (start) or `account deletion failed after its fence commit; …` (deletion), each with error class, code and message, without account IDs, email addresses or token hashes. A lock from the start stays until restart. After an interrupted deletion the API runs the journal cleanup by itself, up to five times over about six minutes (`DELETION_RETRY_DELAYS_MS` in `packages/server/src/deletion-recovery.ts`). It opens cloud/auth again only after a complete cleanup and logs `account deletion cleanup finished; …`. Each failed attempt logs `account deletion cleanup failed N of 5 times; …`; after the last one the lock stays until restart: repair the named cause, then restart the API. The production compose file must provide the same persistent mount and path; the repository template proves nothing about the running server.

A single request without cookie to `/api/account` checks the lock without sending mail: `401` means the auth route is reachable, `503` means still unavailable. This checks neither SMTP delivery nor data. Do not use it as a tight monitor; the route has a request limit.

An authorized but interrupted deletion locks the account against changes until the cleanup finishes, in the running API or on restart. The lock survives a failed database commit and stops a second API process from releasing the account. The existing journal finishes such deletions. A deletion is confirmed only after a durable journal entry and successful database cleanup.

Sign-in links get an internal, not yet activated account ID when issued; only explicit confirmation activates the account. So the current journal can also safely clean a database state from before the first confirmation. Migration 005 invalidates older links without this owner binding; affected players request a new link. With old SQL backups, run the migrations before journal replay and before releasing cloud/auth, as on a normal production start.

Before a database restore: take cloud/auth out of traffic, stop the application, keep the **current** external journal. Restore only the database, start with the current journal and confirm cleanup before traffic returns (commands: [Restore after a loss](deploy.md#restore-after-a-loss)). Never roll the journal back together with an older database state. A missing or damaged journal needs a controlled restore from the newest durable state; never create an empty replacement file and never silently cut an incomplete line. Losing or rolling back database and journal together cannot be detected automatically and is not covered by this restore.

The journal is **never restored from a database backup**. The daily backup keeps an encrypted journal copy as a separate file (see [Deploy: Daily backup](deploy.md#daily-backup)); after a database restore the **current** journal must be replayed so that accounts deleted since stay deleted. The API does this on start before cloud/auth; release traffic only after a successful replay and readiness check.

After a **full-disk image restore**, database and journal can both fall back to an old state. Keep the host isolated from cloud/auth traffic and do not release the API. Get the newest durable journal state from outside the image, restore it under control and let the migrations re-apply it. The last daily copy can also miss deletions confirmed since: its freshness must be clear. Without a complete current revocation state, cloud/auth stay locked until the maintainer has settled the restore. An old journal or an empty new one cannot repair the loss; the joint rollback cannot be detected automatically.

After account writes, an old program image alone is no safe data rollback. Lock the account routes and keep the extra tables instead of deleting them. The deletion journal is kept as durable revocation data; it does not promise immediate removal from unknown infrastructure backups or provider logs.

Operations checks in the configured API container (no credentials on the command line):

```sh
docker compose -f deploy/docker-compose.yml exec api node dist/smtp-check.mjs
docker compose -f deploy/docker-compose.yml exec api node dist/smtp-check.mjs own-mailbox@example.org
docker compose -f deploy/docker-compose.yml exec api node dist/account-role.mjs <account-uuid> admin
# Undo: same command with player; role changes revoke all sessions.
```

## Parked match settlements

PostgreSQL parks a ticket after 10 failed closing transactions caused by ticket errors (#2364). Requests and the sweep share the persistent counter. Lock conflicts and statement timeouts still retry without consuming this budget; connection, resource and shutdown faults still fail the sweep as a whole. A fault swallowed by a shadow savepoint is not a failed closing. These fault rules are unchanged.

The transition logs one `sweep-gave-up` JSON line with `ticket`, `failures` and `code`, including when requests reach the limit without a sweep. Restarting does not emit it again. The ticket stays open with its evidence and pending result intact; it books no partial gold. Sweep selection excludes it, and requests that would write it receive 503 `cloud-unavailable`. Restart, expiry and a new canonical version do not trigger another attempt. The record goes away with its ticket during the existing account purge.

Find parked tickets in the database even if the transition log has rotated (read-only):

```sql
SELECT id, settlement_failures, settlement_fault_code, settlement_parked_at
FROM match_tickets
WHERE settlement_parked_at IS NOT NULL
ORDER BY settlement_parked_at, id;
```

`settlement_parked_at` is epoch milliseconds. Inspect the fault code and repair the underlying problem before releasing a specific ticket. Release is an explicit operator action, never an automatic response to restart:

```sql
UPDATE match_tickets
SET settlement_failures = 0, settlement_fault_code = NULL, settlement_parked_at = NULL
WHERE id = '<ticket-id>' AND status = 'open' AND settlement_parked_at IS NOT NULL;
```

The next due sweep or seat request uses the normal settlement transaction and its existing exactly-once receipts. Release does not itself settle, pay or discard the ticket. Inspect the result after that attempt. If the canonical version has changed, the existing version rule may void the released ticket instead of settling it. A failure while storing the counter logs `settlement-failure-record-failed` with the ticket and fault code, preserves the original error and leaves the ticket available for retry; restore database writes before relying on the retry bound. Older API images ignore parking, so keep traffic stopped if rolling back this behavior while parked tickets exist.

## Economy reconciliation report

`economy-report` compares, per profile, the change in the account save since a baseline with the ledger rows the server has booked since: gold, XP, items (`inventory`, count of new items against purchases), `goldEarned` and `rewardLevel`. The comparison window starts with the first `--baseline` run; another `--baseline` run keeps every stored row and only adds new profiles. Commands in `/srv/wobble-beach/repo` (`node dist/economy-report.mjs [--baseline] [--json]`):

```sh
# Store the baseline (only adds profiles that have none).
docker compose -f deploy/docker-compose.yml exec api node dist/economy-report.mjs --baseline
# Report: one line per differing field, then a summary. Read-only (read-only transaction).
docker compose -f deploy/docker-compose.yml exec api node dist/economy-report.mjs
# The same lines as JSON in a file with mode 600 (it holds account IDs); delete after reading.
(umask 077; docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --json > economy-report.json)
```

The baseline lives in `economy_report_baselines` and goes with its account (`ON DELETE CASCADE`); no file outside the database holds account IDs. The report names accounts only by ID, never by email, and skips accounts with a pending deletion. It neither migrates nor changes anything; only `--baseline` writes. Exit code 0, 1 on error.

Per line: `client` is the change in the save, `server` the sum of ledger rows after the baseline, `diff` the difference. Equal numbers give no line. Labels:

- `quest-gap`: quests the save has claimed since the baseline that the server holds as completed but not claimed, with their gold.
- `achievement-gap`: achievement tiers in `achClaims` since the baseline without a server booking, with their gold.
- `quest-settled`: quest rows without `request_id`, booked at settlement before #1501. Their gold is in `server`.
- `held`: held gold or XP (#1445). Not in the shadow balance but counted in `server`, since the client pays held matches locally. Alone it creates no line; on a differing line it only names the amount.
- `unexplained`: the rest that no label explains.

Judge the `unexplained` lines first. The report computes level gold in the client's level frame: from the baseline `rewardLevel` up to the level from baseline XP plus server XP. The shadow ledger's `level` rows do not count, because its balance started at zero. The client grants milestone items of these levels itself (#1529); they count in `server` under inventory like purchases.

### Integration tests

One command for the PostgreSQL integration tests: `pnpm check:int` starts a disposable `postgres:16-alpine` container on a free loopback port, sets `DATABASE_URL` and `RESTORE_PG_CONTAINER`, runs `pnpm -F @wobble/server test:int` and removes the container with its data volume, also after a red run or an abort (Ctrl-C, SIGTERM). It fails with `left behind: …` if one of the two is still there. It is part of `pnpm check` and so of the gate. Without Docker it stops with a clear message; it skips nothing. `WB_INT_REQUIRE_RESTORE=1` (set by the script) makes the `pg_dump` restore tests fail when `RESTORE_PG_CONTAINER` is missing.

By hand, with your own container (use a port from your worker block):

```sh
docker run --rm -d --name wobble-accounts-pg-w2 \
  -e POSTGRES_USER=wobble_test -e POSTGRES_PASSWORD=wobble_test \
  -e POSTGRES_DB=wobble_test_w2 -p 127.0.0.1:20410:5432 postgres:16-alpine
docker exec wobble-accounts-pg-w2 pg_isready -U wobble_test -d wobble_test_w2
DATABASE_URL=postgres://wobble_test:wobble_test@127.0.0.1:20410/wobble_test_w2 \
RESTORE_PG_CONTAINER=wobble-accounts-pg-w2 \
  pnpm -F @wobble/server test:int
SMTP_TEST_PORT=20402 pnpm -F @wobble/server exec vitest run test/smtp.test.ts
PORT=20400 pnpm test:accounts
docker stop wobble-accounts-pg-w2
```

`pnpm test:accounts` builds its own account harness and tests the browser flows (`tests/accounts/accounts.spec.ts`) without Postgres or SMTP. In a worker, set `PORT` from the assigned `ROTA_PORT_BASE` block. Three runs of the shared collection case: `PORT=$ROTA_PORT_BASE pnpm test:accounts --grep "shared collection" --repeat-each=3`. After a choice, the case waits for the new revision in the other browser before that one writes; the next automatic receive gets 20 seconds (15 seconds idle poll plus slack for HTTP and menu refresh).

This database is for tests only: the tests delete their application tables, and the credentials are disposable. Test only after a successful readiness check.

`RESTORE_PG_CONTAINER` also enables the real SQL backup/restore test with this container's `pg_dump` and `psql`. It restores a pre-deletion state into another isolated database, applies the current external journal through the production start check and re-checks revocation and removal of cloud data. It then removes the extra database and test journal; never use a production database.

The deletion guard (`packages/server/test/deletion-coverage.int.test.ts`, #1512) seeds a row in every table with a foreign key to `accounts` or a `uuid` column named `account`, deletes the account the production way and reports each table that keeps a row (`table <name> keeps <n> row of deleted account`) or has no test row. A new account table needs `ON DELETE CASCADE` on `accounts` or a line in `purge()` (`pg-deletion-store.ts`), plus a test row in `seedEconomyRows` (`test/deletion-coverage.ts`). Friends (#2326, migration 052): `friendships` (`account_lo`, `account_hi`) and `friend_requests` (`sender_account_id`, `receiver_account_id`) cascade from `accounts` on every account column, so a deletion removes the rows on both sides of a pair; the guard seeds a friendship and a request in each direction. The restore test checks the same tables after restore and journal replay. The guard runs in a disposable schema and reads only its own test journal.
