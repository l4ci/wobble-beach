# Account operations and recovery

[Documentation](README.md) · [Project start and commands](../README.md)

## Mail delivery

The SMTP adapter needs `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` (see `deploy/.env.example`). Port 587 uses mandatory STARTTLS, port 465 implicit TLS; certificate checks stay on. Without mail configuration, guest play and the device mirror of the guest state work; the account service reports itself unavailable. Secrets live only in the deployment environment; never copy tokens, links or credentials into operations logs.

Example for [Resend SMTP](https://resend.com/docs/send-with-smtp) after the domain is verified: `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_SECURE=0`, `SMTP_USER=resend`, `SMTP_FROM="Wobble Beach <login@wobble-beach.gg>"`. This was tested from Eve; port 465 was not reachable there. `SMTP_PASS` is a dedicated API key with **Sending access**, limited to the verified domain. Put the key only in the server environment, never in the repository.

On Eve the API container gets the SMTP variables from `/srv/wobble-beach/repo/deploy/.env` through the repository compose; compose paths, mode 600 and the no-expanded-config rule are in the production section of `CLAUDE.md`. The outer `/srv/wobble-beach/compose.yaml` is a former web-only setup.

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

The init command never overwrites a file, and later starts never create a missing journal. With a missing, unreadable or damaged journal, cloud/auth stay locked; local play works. Liveness alone does not confirm cloud readiness; `GET /api/healthz` reports it as `"cloud":false` (see `docs/deploy.md`). The API log names the lock reason once per event: `cloud and accounts locked at start: …` (start) or `account deletion failed after its fence commit; …` (deletion), each with error class, code and message, without account IDs, email addresses or token hashes; the lock itself stays until restart. The production compose file must provide the same persistent mount and path; the repository template proves nothing about the running server.

A single request without cookie to `/api/account` checks the lock without sending mail: `401` means the auth route is reachable, `503` means still unavailable. This checks neither SMTP delivery nor data. Do not use it as a tight monitor; the route has a request limit.

An authorized but interrupted deletion permanently locks the account against changes until restart cleanup finishes. The lock survives a failed database commit and stops a second API process from releasing the account. On restart the existing journal finishes such deletions. A deletion is confirmed only after a durable journal entry and successful database cleanup.

Sign-in links get an internal, not yet activated account ID when issued; only explicit confirmation activates the account. So the current journal can also safely clean a database state from before the first confirmation. Migration 005 invalidates older links without this owner binding; affected players request a new link. With old SQL backups, run the migrations before journal replay and before releasing cloud/auth, as on a normal production start.

Before a database restore: take cloud/auth out of traffic, stop the application, keep the **current** external journal. Restore only the database, start with the current journal and confirm cleanup before traffic returns. Never roll the journal back together with an older database state. A missing or damaged journal needs a controlled restore from the newest durable state; never create an empty replacement file and never silently cut an incomplete line. Losing or rolling back database and journal together cannot be detected automatically and is not covered by this restore.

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

## Reconciliation report before the server economy cutover

`economy-report` (#1513, task T4 of the plan on #1347) compares, per profile, the change in the account save since a baseline with the ledger rows the server has booked since: gold, XP, items (`inventory`, count of new items against purchases), `goldEarned` and `rewardLevel`. The comparison window starts with the first `--baseline` run on Eve, so store the baseline right after deploying migration 035 (step V2 below). Commands in `/srv/wobble-beach/repo`:

```sh
# Once after the deploy: store the baseline. Another run keeps every stored row and only adds new profiles.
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
- `late`, `late-written`, `late-unopened`: rows after a cutover rollback (T6, PR #1543). They appear only with `--late`, never in the report without the flag; before a rollback they do not exist. `late`: not yet in the save; `late-written`: entered by `--write-late`; `late-unopened`: profile without opening (first synced while the switch was on); never written back, not even by hand (decision on #1544). Cost: on a rollback these profiles lose their late gold and late XP. Procedure: rollback R5 below.
- `unexplained`: the rest that no label explains.

Before the cutover `quest-gap` and `achievement-gap` never close: the client sends claims only once the server economy is live. They are expected. Judge the `unexplained` lines. The report computes level gold in the client's level frame: from the baseline `rewardLevel` up to the level from baseline XP plus server XP. The shadow ledger's `level` rows do not count, because its balance started at zero. The client grants milestone items of these levels itself (#1529); they count in `server` under inventory like purchases.

### Integration tests

One command for the PostgreSQL integration tests: `pnpm check:int` starts a disposable `postgres:16-alpine` container on a free loopback port, sets `DATABASE_URL` and `RESTORE_PG_CONTAINER`, runs `pnpm -F @wobble/server test:int` and removes the container. It is part of `pnpm check` and so of the gate. Without Docker it stops with a clear message; it skips nothing. `WB_INT_REQUIRE_RESTORE=1` (set by the script) makes the `pg_dump` restore tests fail when `RESTORE_PG_CONTAINER` is missing.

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

The deletion guard (`packages/server/test/deletion-coverage.int.test.ts`, #1512) seeds a row in every table with a foreign key to `accounts` or a `uuid` column named `account`, deletes the account the production way and reports each table that keeps a row (`table <name> keeps <n> row of deleted account`) or has no test row. A new account table needs `ON DELETE CASCADE` on `accounts` or a line in `purge()` (`pg-deletion-store.ts`), plus a test row in `seedEconomyRows` (`test/deletion-coverage.ts`). The restore test checks the same tables after restore and journal replay. The guard runs in a disposable schema and reads only its own test journal.

## Cutover day: switching to the server economy (#1347)

Runbook for the day `ECONOMY_LIVE=1` is set on Eve; then the server owns gold, XP, items and reward counters of every signed-in profile. Plan: #1347 (`rota item note show 1347 --kind plan`). All commands run on Eve in `/srv/wobble-beach/repo`, except where "dev machine" is stated. No step prints `deploy/.env` or an expanded compose config.

State at writing (2026-11-26, `main` at 2da18b1bf): merged are T1 (#1518, PR #1527), T2 (#1516, PR #1524), T4 (#1513, PR #1536), T6 (#1532, PR #1543), T7 (#1519, PR #1525), T9 (#1533, PR #1545), the client set purchase (#1523, PR #1537), the level reward fence (#1529, PR #1546) and waiting for the ticket at start (#1540, PR #1542). Their commands and log lines are checked against `main`, not run on Eve. Check the preconditions before the date.

### Preconditions

- **T9 deployed** (#1533, PR #1545): the client takes the protected fields from every save response. T9 ships before the switch, with empty `ECONOMY_LIVE` (decision on #1547); operator check 4 proves it. Without T9 every sync writes two revisions (step 15).
- **Accepted cost of T9** (decision on #1547): from the T9 deployment on, even with the switch off, a signed-in device whose first economy fetch fails earns no gold or XP; shop and claims show "needs connection" until a fetch succeeds. Not a cutover bug if reported: check the connection, reload the game.

### Maintainer decisions

All decided on 2026-11-25 (decision comments on #1347 and #1521).

- **Q6** Late rows after a rollback: after 24 h an operator command writes their gold and XP into the saves: `economy-report.mjs --write-late` (T6, PR #1543). A second run writes nothing (R5).
- **Q7** Second cutover after a rollback: allowed, but only with a per-epoch achievement baseline, built only if a rollback really happens. Today there is only epoch 1 (R6).
- **Q9** Report window: no fixed wait (replaces the earlier "1 day" on 2026-11-26; decision on #1347). The baseline follows the T4 deployment; the switch may follow once the other steps are done. The report still runs once on production, and the maintainer gives the go on its `unexplained` lines (step 9). Cost: with very few matches, a rare booking bug can go unnoticed.
- **Q10** Rehearsal restore: on Eve in disposable containers with copies of dump and journal. Production data stays on Eve; the production volume and real journal are never mounted (step 8).
- **Q11** Backup before the switch: one checked dump and one deletion journal copy, both also outside Eve, by hand (steps 3 to 5). Both are deleted by hand within 14 days, as #1378 requires for dumps with deleted accounts. After that only rollback by write-back (T6) remains, not by restore. The later decision on #771 of 2026-11-26 adds a daily backup; these one-off copies keep their deletion date. Delete commands: [Delete copies (Q11)](#delete-copies-q11).
- **Q12** Profiles that exist on only one device at the switch (never synced) start fresh, as announced.
- **#1529 (b)** Level rewards across the switch: the client grants the milestone item (level 5, 10, 15 and 20); the server fence keeps a sent milestone item only up to the level from server XP. No migration. Accepted: a modified client gets at most these four cosmetic parts for levels reached on the server, also outside the season. Fence: #1529; client side: T9 (#1533). Both deployed before the switch (check 4).

### Lead-up: baseline before cutover day

The T4 deployment is a separate, earlier deployment, not step 6 on cutover day.

- **V1** Deploy T4: `deploy/deploy.sh`. Good: exit code 0, release check as in step 6. Stop: on any other exit code.
- **V2** Write the baseline (T4, PR #1536): `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --baseline`. Good: exit code 0 and `economy-report baseline: <n> profiles stored, <k> kept from an earlier run` with `n` above 0 on the first run. A later run keeps every stored row and only adds new profiles; the comparison window starts at the first run. Stop: on `economy-report failed: …`; without a baseline there is no report.
- **V3** No minimum wait (Q9): cutover day may start right after V2. More play between V2 and step 9 means more matches in the report. Step 6 writes no new baseline.

### Operator checks

No PR proves these. Each check says when it runs; any wrong result stops the cutover.

1. After step 6: check the environment of the running `api`.
   `docker compose -f deploy/docker-compose.yml exec -T api printenv MATCH_VERIFY`
   Good: `1`. Then `docker compose -f deploy/docker-compose.yml exec -T api printenv ECONOMY_LIVE`. Good: an empty line (compose passes the variable through empty).
2. After step 6: read the revision of the running `api` image.
   `docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$(docker compose -f deploy/docker-compose.yml ps -q api)"`
   Good: equal to `git rev-parse HEAD` in the checkout after step 6.
3. After step 6: read the migration states.
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc "SELECT name FROM schema_migrations WHERE name >= '029' ORDER BY name"`
   Good: every file from `ls packages/server/migrations` from 029 on is in the list, at least up to 037 (037 from T1, 035 from T4). 036 exists only if #1511 brings a migration; PR #1520 brings none.
4. After step 6, on the dev machine in a `main` checkout, with `REV` = revision from check 2: for each PR, check that it is in the running image.
   `git merge-base --is-ancestor "$(gh pr view <PR> --json mergeCommit -q .mergeCommit.oid)" "$REV" && echo deployed`
   Good: `deployed` for #1515 (#1346 slice 4), #1502, #1520 (#1511), #1524 (T2, client moves to `/v4`), #1525 (T7), #1527 (T1), #1536 (T4), #1537 (#1523, client set purchase), #1543 (T6), #1546 (#1529, level reward fence), #1542 (#1540, waiting for the ticket), #1545 (T9), the PR of T5 and the PRs of #1445, #1496 and #1339. Merged alone is not enough.
   Then: `gh issue view 1529 --json state -q .state` and the same for #1530. Good: `CLOSED` for both (follow-ups from the reviews of #1524 and #1527).
5. Before step 9: check the report baseline (table from migration 035, T4).
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc "SELECT count(*), to_timestamp(min(taken_at) / 1000) FROM economy_report_baselines"`
   Good: count above 0, the time is before step 6 (V2). `taken_at` stores milliseconds, hence the division.
6. Before step 3: check that the deletion journal is a regular file.
   `docker compose -f deploy/docker-compose.yml exec -T api sh -c 'test -f /var/lib/wobble-deletions/journal.jsonl && echo regular'`
   Good: `regular`. Stop on any other output. Never re-initialize the journal or create an empty replacement.
7. Before step 3 and after step 6: check that the last start applied the journal without error.
   `curl -s https://wobble-beach.gg/api/healthz`
   Good: `"cloud":true`. On `"cloud":false` stop and follow [Separate deletion journal and restore](#separate-deletion-journal-and-restore).
8. Before step 3 and again right before step 11: count open deletions.
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc 'SELECT count(*) FROM pending_account_deletions'`
   Good: `0`. Else stop: before step 3, the rehearsal in step 8 would append open deletions to its journal copy and differ from production; before step 11, the switch start would open an account being deleted, so wait for the deletion.
9. After step 6: list the rollback images.
   `docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^wobble-beach-(api|web):rollback-'`
   Good: at least one tag each for `api` and `web`.
10. After step 6: check the quick match list.
    `grep -E '^SIGNAL_BUILD_IDS=' deploy/.env`
    Good: exactly one ID, equal to `docker run --rm --entrypoint cat wobble-beach-web:latest /etc/wobble-build-id`.
11. Before step 9: the copies from steps 3 to 5 and the rehearsal from step 8 are done and good. Free space: `df -h /srv/wobble-beach/backups`. Good: more free than twice the size of the dump from step 3.

### Cutover day steps

Run the steps in order. Each gives the command, the good result and when to stop. After a stop, do not go on; ask the maintainer.

1. **Date and announcement.** The maintainer names the date. The announcement "last sync before the cutover" is published. V2 is done. Operator checks 6 to 8 are green.
   Stop: without date, announcement or the baseline from V2.

2. **Set timestamp and backup folder** (in the same shell up to step 10):
   `B=/srv/wobble-beach/backups; TS=$(date -u +%Y%m%dT%H%M%SZ); umask 077`

3. **Dump before the migrations.**
   `docker compose -f deploy/docker-compose.yml exec -T db pg_dump -U wobble --no-owner --no-privileges wobble | gzip > "$B/cutover-$TS.sql.gz"`
   Then check: `gzip -t "$B/cutover-$TS.sql.gz" && gzip -dc "$B/cutover-$TS.sql.gz" | grep -Fx -- '-- PostgreSQL database dump complete'`
   Good: the final line shows. The `cutover-` prefix keeps `migrate.sh` from deleting this dump; delete it by hand per Q11.
   Stop: without the final line. Delete the file and repeat the step.

4. **Copy of the deletion journal.**
   `docker compose -f deploy/docker-compose.yml exec -T api cat /var/lib/wobble-deletions/journal.jsonl > "$B/cutover-$TS-journal.jsonl"`
   Then compare: `docker compose -f deploy/docker-compose.yml exec -T api wc -c /var/lib/wobble-deletions/journal.jsonl` and `wc -c "$B/cutover-$TS-journal.jsonl"`
   Good: the same byte count. The original in the volume stays untouched.
   Stop: on a different count.

5. **Copies outside Eve, before the migrations.** On the dev machine, with `TS` from step 2, in a separate folder:
   `scp "eve:/srv/wobble-beach/backups/cutover-$TS.sql.gz" "eve:/srv/wobble-beach/backups/cutover-$TS-journal.jsonl" .`
   Checksums on Eve: `( cd "$B" && sha256sum cutover-$TS.sql.gz cutover-$TS-journal.jsonl )`. On the Mac in the copies folder: `shasum -a 256 cutover-$TS.sql.gz cutover-$TS-journal.jsonl`.
   Good: equal checksums, files in mode 600. Note the deletion date (dump date plus 14 days).
   Stop: on a checksum mismatch.

6. **Dark deployment.** `deploy/deploy.sh`
   It builds, writes its own dump `pre-deploy-*` (stays on Eve), applies the new migrations and re-creates `api`, then `web`: the new client speaks `/v4` (T2), so the API must run first. `ECONOMY_LIVE` stays empty.
   Good: exit code 0, the log line `migrate.sh: dump written to …`, then the release check: `curl -s https://wobble-beach.gg/api/healthz` shows the new `version` and `"cloud":true`, and `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://wobble-beach.gg/api/account/matches/tickets` answers `401`.
   Stop: on any other exit code. `deploy.sh` has then already rolled back (see the database migrations section of `docs/deploy.md`).

7. **Operator checks 1 to 4, 7, 9 and 10.** Stop: on a wrong result.

8. **Rehearsal restore on Eve (Q10).** Use the image from step 6, never a hand-built one (that loses rollback images, #1392). Use a **copy** of the journal, never the volume `wobble-beach_deletions`: the start appends open deletions to the journal. The password `rehearsal` is a throwaway value. The rehearsal ran on 2026-11-26 on Eve with the image of 2da18b1bf (decision comment on #1347): every sub-step gave the good result, none needed changes (`n` = 2 profiles, `m` = 1 save). Not rehearsed: a failed close, the way out in R4, and `--write-late` with real late rows.
   1. Create an internal network: `docker network create --internal wobble-rehearsal`
   2. Start a throwaway database with the same image as `db` in `deploy/docker-compose.yml`: `docker run -d --name wobble-rehearsal-db --network wobble-rehearsal -e POSTGRES_USER=wobble -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=wobble postgres:16-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139`. If the digest in the compose file changes, use that one.
   3. Wait until it is ready: `docker exec wobble-rehearsal-db pg_isready -U wobble -d wobble`. Good: `accepting connections`.
   4. Load the dump from step 3: `gzip -dc "$B/cutover-$TS.sql.gz" | docker exec -i wobble-rehearsal-db psql -q -v ON_ERROR_STOP=1 -U wobble -d wobble`. Good: exit code 0. Stop: on any error.
   5. Put the journal copy in its own volume, writable for user `node`: `docker volume create wobble-rehearsal-journal`, then `docker run --rm -i --user root --entrypoint sh -v wobble-rehearsal-journal:/j wobble-beach-api:latest -c 'cat > /j/journal.jsonl && chown -R node:node /j' < "$B/cutover-$TS-journal.jsonl"`
   6. Apply migrations: `docker run --rm --network wobble-rehearsal -e DATABASE_URL=postgres://wobble:rehearsal@wobble-rehearsal-db:5432/wobble wobble-beach-api:latest node dist/migrate.mjs`. Good: exit code 0; it applies the same migrations as step 6 on the same data. Stop: on an error.
   7. Count profiles in the dump: `docker exec wobble-rehearsal-db psql -U wobble -d wobble -tAc "SELECT count(*) FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d WHERE d->>'key' LIKE 'profile:%' AND jsonb_typeof(d->'body') <> 'null'"`. Note the number as `n`.
   8. Start an API with the switch, without a published port: `docker run -d --name wobble-rehearsal-api --network wobble-rehearsal -e DATABASE_URL=postgres://wobble:rehearsal@wobble-rehearsal-db:5432/wobble -e DELETION_JOURNAL_PATH=/var/lib/wobble-deletions/journal.jsonl -e MATCH_VERIFY=1 -e ECONOMY_LIVE=1 -v wobble-rehearsal-journal:/var/lib/wobble-deletions wobble-beach-api:latest`
   9. Read the log: `docker logs wobble-rehearsal-api 2>&1 | grep -E 'economy|cloud and accounts locked'`. Good: `economy opened: epoch 1, <n> profiles` with `n` from sub-step 7 (T1, PR #1527) and no line `cloud and accounts locked`. Stop: on a different number, on `economy opening failed: …` or on a lock.
   10. Spot-check three profiles: `docker exec wobble-rehearsal-db psql -U wobble -d wobble -c "SELECT o.profile_id, o.gold, o.xp, d->'body'->>'gold' AS save_gold, d->'body'->>'xp' AS save_xp FROM economy_openings o JOIN account_collections c ON c.account_id = o.account_id CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d WHERE d->>'key' = 'stats:' || o.profile_id ORDER BY random() LIMIT 3"`. Good: `gold` equals `save_gold`, `xp` equals `save_xp` (a missing save value counts as 0). Table from migration 037 (T1); gold and XP live in the document `stats:<id>`, as in the 2026-11-26 rehearsal. A profile without a `stats:<id>` document gives no row here; fewer than three rows are then no error. Stop: on a mismatch.
   11. Restart the rehearsal API without the switch: `docker rm -f wobble-rehearsal-api`, then the same command as sub-step 8 without `-e ECONOMY_LIVE=1`.
   12. Read the log: `docker logs wobble-rehearsal-api 2>&1 | grep economy`. Good: `economy closed: epoch 1, <m> saves written back`. `m` counts saves (accounts with at least one profile), not profiles; `m` is above 0 and at most `n` from sub-step 7. Stop: on `economy closing failed: …` or without this line. The rehearsal API has no restart policy: it then exits with code 1 and stays down (`docker inspect -f '{{.State.ExitCode}}' wobble-rehearsal-api` shows `1`). Clean up and note the error in the issue.
   13. Clean up: `docker rm -f -v wobble-rehearsal-api wobble-rehearsal-db && docker volume rm wobble-rehearsal-journal && docker network rm wobble-rehearsal`. Good: `docker ps -a --filter name=wobble-rehearsal -q` prints nothing.
   Note every sub-step that differs from this text in the issue, and fix this section.

9. **Reconciliation report on production** (T4, PR #1536). Run operator checks 5 and 11 first.
   `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs`
   Then the same lines as a file: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --json > "$B/cutover-$TS-report.json"` (mode 600 through `umask 077` from step 2).
   Good: exit code 0 and the summary `economy-report: <n> profiles compared since <time>; <d> differ in <r> rows (labels: …).` The time is the one from check 5. Labels: see [the reconciliation report section](#reconciliation-report-before-the-server-economy-cutover); `quest-gap` and `achievement-gap` are expected, `held` is only a note, milestone items count like purchases (#1529 (b)). Few lines are no reason to stop: the report holds very few matches (Q9). Stop: on `economy-report: no baseline yet`; go back to V2, then repeat step 9.
   The maintainer reads the `unexplained` lines and says go or no-go. Stop: without an explicit go.

10. **Back up `deploy/.env`.**
    `cp deploy/.env "$B/cutover-$TS-env"`
    Good: `ls -l "$B/cutover-$TS-env"` shows mode `-rw-------`. `deploy/deploy.sh` cleans only `env-*` in this folder (keeps 10), so this `cutover-` backup stays until deleted per Q11. Stop: if the file is missing or has another mode.

11. **Set the switch.** Only with the maintainer's explicit go from step 9 and after operator check 8 (right before). Stop: without a go, do not start this step.
    Check whether the line exists: `grep -c '^ECONOMY_LIVE=' deploy/.env`. On `0`: `echo 'ECONOMY_LIVE=1' >> deploy/.env`. On `1`: `sed -i 's/^ECONOMY_LIVE=.*/ECONOMY_LIVE=1/' deploy/.env`.
    Good: `grep -x 'ECONOMY_LIVE=1' deploy/.env` prints exactly this line. Stop: on no line or more than one; copy the backup from step 10 back.

12. **Re-create only `api`.**
    `docker compose -f deploy/docker-compose.yml up -d --no-deps api`
    Good: `curl -s https://wobble-beach.gg/api/healthz` answers `200` with `"cloud":true` and `"economy":"live"`. The `economy` field exists only with `ECONOMY_LIVE=1` (#1530, `packages/server/src/routes/health.ts`, health route in `docs/deploy.md`). A plain restart does not pick up the variable. Stop: on another status, `"cloud":false`, `"economy":"closed"` or no `economy` field; roll back from R1.

13. **Check that live is on.** A failed or deferred opening shows `"economy":"closed"` in `/api/healthz` and the API runs on closed. First `curl -s https://wobble-beach.gg/api/healthz`, good: `"economy":"live"`. Then the log (lines from T1, PR #1527, and `main.ts`):
    `docker compose -f deploy/docker-compose.yml logs --since 10m api | grep -E 'economy (opened|live|opening failed|opening deferred|stays closed)'`
    Good: `economy opened: epoch 1, <n> profiles`. `n` matches the count from step 8.7, plus profiles added since the dump.
    Then, on the signed-in test device, read `GET /api/account/economy/<test-profile-id>` in the developer tools. Good: `"live":true`, gold and XP as before the switch.
    Then start a bot match on the test device. With the switch, a start waits at most 1.5 s for its ticket (#1540, PR #1542); a spinner shows after a short time and clicks and keys do nothing. Good: the match starts within 1.5 s and pays gold at the end. A match started without a ticket pays nothing. Stop: if every start ends without gold (no tickets arrive). Roll back.
    Stop: on `"economy":"closed"`, `economy opening failed: …`, `economy opening deferred: …` (deletion journal not reconciled), `economy stays closed` or `"live":false`. The API then runs closed (no protection, no 426). Roll back R1 to R3 and find the cause.

14. **Check old clients** (T2, PR #1524):
    `curl -s -o /dev/null -w '%{http_code}\n' -X PUT https://wobble-beach.gg/api/v3/account/saves`
    Good: `426`. Stop: on any other code, because old tabs then keep writing gold. Roll back.

15. **Watch for one hour.**
    - Errors in the log (not checked whether the pattern hits every error line): `docker compose -f deploy/docker-compose.yml logs --since 1h api | grep -E '"status":5[0-9][0-9]|error'`. Good: no new errors against the hour before the switch.
    - Openings equal saves: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs` (T4). Good: no new `unexplained` lines.
    - Release check as in step 6.
    - Test device: sync twice (T9, PR #1545). Good: exactly one new revision. Two revisions mean T9 is missing or not working.
    Stop: on any of these errors, roll back.

### Rollback

Only on the maintainer's decision. Players keep what they earned with the switch on (T6, PR #1543): a start without `ECONOMY_LIVE` closes the open epoch and writes the server's view into the saves. Trigger the start as in R3, not through `deploy/deploy.sh`.

- **R1** Back up `deploy/.env`: `( umask 077; cp deploy/.env /srv/wobble-beach/backups/rollback-$(date -u +%Y%m%dT%H%M%SZ)-env )`. Not `env-*`: `deploy/deploy.sh` cleans up those names.
- **R2** Remove the switch: `sed -i '/^ECONOMY_LIVE=/d' deploy/.env`. Good: `grep -c '^ECONOMY_LIVE=' deploy/.env` prints `0`.
- **R3** Re-create only `api`: `docker compose -f deploy/docker-compose.yml up -d --no-deps api`
- **R4** Check the log, with timestamps: `docker compose -f deploy/docker-compose.yml logs -t --since 10m api | grep economy`. Good: `economy closed: epoch 1, <m> saves written back` and `curl -s https://wobble-beach.gg/api/healthz` answers `200`. A later start writes nothing and logs no such line.
  - On `economy closing failed: <cause>; the epoch stays open and the API does not start until a boot closes it` the API exits with code 1 and Docker keeps restarting it (`restart: unless-stopped`): `docker compose -f deploy/docker-compose.yml ps api` shows `Restarting`, `/api/healthz` does not answer `200`. Intended: with an open epoch and no switch the API must not run. Fix the cause from the log line (for example an unreachable database); the next restart closes the epoch. Do not redeploy, do not touch the journal. If the error persists, the maintainer decides: wait and fix, or copy the R1 backup back and re-create `api` as in R3. The API then runs with the switch, the epoch stays open, and the rollback is repeated later. This way out is confirmed by the maintainer (decision on #1521) but not rehearsed.
  - On `economy closing (if an epoch is open) deferred: the deletion journal is not reconciled; the economy is not live` the deletion journal is not reconciled. First follow [Separate deletion journal and restore](#separate-deletion-journal-and-restore); the next start closes the epoch.
- **R5** No earlier than 24 h after the `economy closed: …` line from R4 (note its log timestamp), list the late rows. The operator, not the code, guards this deadline. Late rows come from switch-period tickets the client finishes only afterwards. Command: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --late`. Good: one line per profile with `late`, `late-written` or `late-unopened`, then `economy-report --late: <p> profiles with late rows not yet written back (gold <g>, xp <x>); …`. With `--json` the same lines as JSON.
  Then write back (Q6): `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --write-late`. Good: `economy-report --write-late: <p> profiles written back (gold <g>, xp <x>), <s> skipped (no longer in the save)`. A second run writes nothing. While an epoch is open, the command refuses: `economy-report failed: epoch <n> is open: late rows exist only after the rollback closed it`; then R4 did not complete.
  `--late` lists `late-unopened` rows (profiles first synced while the switch was on); `--write-late` never pays them (decision on #1544, final). Cost: these profiles lose their late gold and late XP on a rollback. Do not book them by hand.
- **R6** A second cutover first needs the per-epoch achievement baseline (Q7). Without it the economy stays closed on the next start; the log says `economy stays closed (live: false): …` (T1, PR #1527).
- **R7** Only with damaged data and only up to 14 days after the dump (Q11): restore the dump from step 3 per [Separate deletion journal and restore](#separate-deletion-journal-and-restore), with the **current** journal, never the copy from step 4. Then apply the migrations as on a normal start. All writes since the dump are lost. The journal is never re-initialized. After 14 days only rollback by write-back remains (R1 to R5).

### Delete copies (Q11)

At the latest on the deletion date from step 5 (date of the dump from step 3 plus 14 days, #1378). After that there is no rollback by restore (R7); R1 to R5 stay possible. `TS` is the timestamp from step 2.

- **L1** On Eve: `cd /srv/wobble-beach/backups && ls -l cutover-$TS* rollback-*-env 2>/dev/null`. Good: the list shows only files of this cutover: `cutover-$TS.sql.gz` (dump), `cutover-$TS-journal.jsonl` (journal copy), `cutover-$TS-report.json` (report with account IDs), `cutover-$TS-env` (backup of `deploy/.env`) and, after a rollback, `rollback-<time>-env` from R1.
- **L2** Delete on Eve: `rm -f cutover-$TS.sql.gz cutover-$TS-journal.jsonl cutover-$TS-report.json cutover-$TS-env rollback-*-env`. Good: `ls cutover-$TS* rollback-*-env 2>/dev/null` prints nothing. `migrate.sh` deletes the `pre-deploy-*` dumps from step 6 itself after 14 days.
- **L3** On the dev machine in the folder from step 5: `rm -f cutover-$TS.sql.gz cutover-$TS-journal.jsonl`. Good: `ls cutover-$TS* 2>/dev/null` prints nothing. There are no other copies (Time Machine, cloud storage); if some exist anyway, delete them there too.
- **L4** In issue #1347 note: date of deletion, on Eve and outside.
