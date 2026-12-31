# Deploy

[Documentation](README.md) · [Project start and commands](../README.md)

Client, API and Postgres run under Docker Compose in edge mode: ports 80/443 and TLS belong to an edge Caddy on the host. `web` (Caddy) serves `dist/` as plain HTTP and publishes only `127.0.0.1:${WEB_PORT:-8092}`; `api` (Fastify with signaling, `packages/server`) publishes only `127.0.0.1:${API_PORT:-8093}`; `db` (Postgres 16) publishes nothing. `api` runs with `TRUST_PROXY=loopback,uniquelocal` (a list of proxy addresses, CIDRs or the names `loopback`, `linklocal`, `uniquelocal`; the start refuses `1` and `true`): `req.ip` is the nearest `X-Forwarded-For` entry outside these networks, so a header forged by the client does not count. Per-IP budgets key IPv6 by /64. The client backs up profiles, stats and streaks to the cloud only when built with `VITE_API_ORIGIN` (Compose passes the build argument `VITE_API_ORIGIN`, filled from `API_ORIGIN`, default `/api`). Migrations run when `api` starts; updates, also with a new migration, go through `deploy/deploy.sh`, which runs `deploy/migrate.sh` before recreating containers ([Database migrations](#database-migrations)). Check: `curl -X POST https://<domain>/api/devices` answers 201.

VPS prerequisites: Docker with the Compose plugin, `git`, an edge Caddy on 80/443, DNS for `wobble-beach.gg` and `www.wobble-beach.gg` pointing at the VPS (Eve: IPv4 `46.62.212.243`; AAAA only with a reachable IPv6 address). The edge Caddy imports the snippet `deploy/caddy/wobble-beach.fun.caddy` (copied to `/etc/caddy/`, `import wobble-beach.fun.caddy` in the `Caddyfile` there, then reload Caddy), which sends `/api/*` without the prefix straight to `127.0.0.1:8093` (API and signaling, so the client IP is correct) and everything else to `127.0.0.1:8092`.

The public origin is `https://wobble-beach.gg`. On Eve, `www.wobble-beach.gg` redirects permanently to it, keeping path and query. Each `http://` and `https://` variant of `www.wobble-beach.gg` takes one `301` straight to the origin (#2133): the snippet lists the `http://` addresses explicitly, so Caddy adds no `308` to HTTPS in between. The snippet keeps its historical file name because Eve's shared Caddyfile imports it. Changing it: [Compare the edge snippet with the repository](#compare-the-edge-snippet-with-the-repository).

`deploy/.env` must set `PUBLIC_ORIGIN=https://wobble-beach.gg` and `SMTP_FROM="Wobble Beach <login@wobble-beach.gg>"`. The Resend sending key is limited to `wobble-beach.gg`; a new sending domain needs its own Resend verification and must be added to the key. After an environment change, recreate the API container with `docker compose -f deploy/docker-compose.yml up -d --no-deps api`; a plain restart does not load new variables.

The optional sign-in limits are in `deploy/.env.example`; [Accounts](accounts.md) describes rules and time windows. `AUTH_MAIL_ADDRESS_BUCKET_CAPACITY` caps the separate registry of per-address mail buckets, `AUTH_BUCKET_CAPACITY` the other account buckets (per IP, global mail limits, confirmation and session). Each has its own default of 10000 and maximum of 1000000 buckets; a value in `AUTH_BUCKET_CAPACITY` does not change the address capacity. Compose passes missing values as empty strings, so the server uses the default; existing `deploy/.env` files, also on Eve, need no new entry.

Integer API environment values (ports, limits, time windows) may contain only the decimal digits `0` to `9`; leading zeros are allowed. Empty or unset means default. Signs, spaces, decimal points, exponents such as `1e3` and hex such as `0x10` stop the start. Value ranges are unchanged. Errors name the variable and the allowed range, never the given value.

Never keep a backup of `deploy/.env` in the checkout: it makes `git status` dirty (`.gitignore` ignores `deploy/.env.*` except `deploy/.env.example`, but the file would still sit next to the secrets in the repository). Store backups in `/srv/wobble-beach/backups` with mode 600:

```
sudo install -d -m 700 /srv/wobble-beach/backups
( umask 077; cp deploy/.env /srv/wobble-beach/backups/env-$(date -u +%Y%m%d-%H%M%S) )
```

`deploy/deploy.sh` makes its own backup there before each change it makes to `deploy/.env`. After the first setup with `up -d --build`, `SIGNAL_BUILD_IDS` is empty (quick-match guard off) until the first `deploy/deploy.sh` run.

First setup:

```
git clone <repo-url> /srv/wobble-beach/repo && cd /srv/wobble-beach/repo
cp deploy/.env.example deploy/.env      # set your own POSTGRES_PASSWORD (deploy.sh refuses empty and change-me), optionally change WEB_PORT and API_PORT
docker compose -f deploy/docker-compose.yml up -d --build
curl -H "Host: wobble-beach.gg" http://127.0.0.1:8092/    # 200 with index.html
curl -X POST http://127.0.0.1:8093/devices                 # 201: API is running
```

The web image builds with `pnpm build` (`deploy/Dockerfile.web`), without `WB_DEBUG_HOOK`: the debug hook (`window.__wbDebug` with point fixtures) belongs only in test builds (`pnpm build:test`, `pnpm build:cloud:test`, `WB_DEBUG_HOOK=1`). A release build ignores `?wbdebug=1`; `tests/unit/build/debug-hook-flag.test.ts` builds without the flag and checks that the fixtures are missing. Never set `WB_DEBUG_HOOK` in `deploy/Dockerfile.web` or in the Compose file.

The web image also writes a Brotli file next to each text file of the build (`scripts/precompress.mjs`); local and test builds do not. `web` sends it to browsers that accept Brotli (`precompressed br` in `deploy/Caddyfile`) and packs for every other browser during the request, as before. The files in the image do not change at runtime (read-only container), so a `.br` file cannot be out of date.

Order for a save format change: build and recreate `api` first, publish the new `web` afterwards (`deploy/deploy.sh` does this). Older clients then get `426 save-upgrade-required` on the old save routes and must reload; their local copies stay. A new client on an old server gets `404` for the new routes, holds changes locally and does not fall back to an older prefix. The new client uses `/v4/sync` and `/v4/account/saves`. `/v3` answers `426` like the other old prefixes, without changing stored documents or revisions. Sign-in, device registration and signaling keep their routes.

After new ball equipment has been saved, never roll the API back to an old save decoder: an old API image could remove ownership and restore spent gold. For a presentation bug, revert only the presentation and keep the current save decoder and v2 support in client and API; the alternative is a coordinated data restore.

Every update goes through `deploy/deploy.sh` ([Scripted deployment](#scripted-deployment)). The old rollback with `git checkout deploy-<date>` is gone; it detached the checkout and broke the next `git pull`.

## Daily backup

`deploy/backup.sh` is the template for a daily backup: a PostgreSQL custom dump (`pg_dump -Fc` from `db`) and a **separate**, read-only copy of the deletion journal. A one-off container (`compose run --rm --no-deps -T api cat ...`) reads the journal, so `api` need not run; no server starts. Both get the same UTC timestamp in their names (`backup-<UTC>-<pid>.dump` and `backup-<UTC>-<pid>-journal.jsonl`). Files are written to `.partial` first, then renamed, so an aborted dump is never published. The script creates no lasting container and no journal, and prints no environment values or expanded Compose config.

Before transfer, `age` encrypts each file separately for the public recipient from the configuration (`.age`). The private **age** key stays only on the restore machine, never on the host. Without a recipient the run fails; the local plaintext copies stay for a controlled retry. Only the encrypted files go by SFTP in batch mode over SSH through the private network to separate storage at the maintainer's, each uploaded as `.partial` and then renamed. The target needs only SFTP, no shell and no `rsync`. Target, access and host key stay outside the checkout; no real target data goes into the repository, issues or PRs.

Each run keeps the **unencrypted database dump and unencrypted journal copy** next to the `.age` files on the host. This is accepted because the host already holds the production database and the current journal; the backup directory has mode 700, new files mode 600. Encryption protects the transport and the separate storage, not these local copies. Every run that holds the lock, successful or failed, deletes the script's own finished files older than `BACKUP_KEEP_DAYS` (default **14 days**), by modification time. The newest database dump and the newest journal copy (with their `.age` files) stay at any age, so a long outage never removes the last good backup. It never touches `cutover-*`, `rollback-*`, `env-*` or foreign names.

The same step deletes the pre-deploy dumps that `deploy/migrate.sh` writes, once they are older than **14 days** by the time in their name. Only files named exactly `pre-deploy-YYYYMMDDTHHMMSSZ.sql.gz` in `BACKUP_PRE_DEPLOY_DIR` qualify. `deploy.sh rollback` switches images only and needs none of these dumps; copy a dump elsewhere if a manual database restore may need it later.

If the journal cannot be read, the database dump is still encrypted and transferred, the newest remote journal copy is not deleted, and the run then fails.

With `BACKUP_REMOTE_KEEP_DAYS` the script also deletes remote backups after a successful upload: 1–9999 sets the period in days; empty or unset means **14 days** (#1378, #1867: the dumps also hold deleted accounts). Only an explicit `0` turns deletion off; then the operator must cap remote dumps at 14 days some other way. Only the exact finished names `backup-<UTC>-<pid>.dump.age` and `backup-<UTC>-<pid>-journal.jsonl.age` qualify, aged by their UTC timestamp, not the remote modification time. The script lists only the configured target directory and deletes names one by one, without wildcards. So the backup access needs delete rights by default; check this before the first run of this version, or every run fails after the upload with `remote retention remove failed`. List or delete errors fail the run without a success ping; the files just uploaded stay. Remote deletion runs only after a successful upload. Choose at most 14 days, and also cap snapshots and other copies on the storage (#1378). The manual cutover copies keep their own deletion date.

The maintainer owns failed or missing runs. Errors name the step and exit code, exit non-zero and appear in `journalctl -u wobble-backup.service`; on a transfer error the local finished files stay. `BACKUP_DEADMAN_URL` reports to an external dead man's check: a fully successful run pings the URL, a failed run pings it with `/fail` appended. A run that never starts, or fails before the lock (configuration or backup directory), sends nothing, so the check turns red when the success ping is missing. Set its period to one day with a grace time for a catch-up run, and its recipient to the maintainer. Without the URL there is no alarm, each successful run says so in the journal, and the operator must check timer and journal daily. See [Alarms](#alarms).

Installation (only after the merge, together with the maintainer; the template itself installs nothing):

1. On the host, install `age`, the OpenSSH client (with `sftp`), `curl` and `flock` (util-linux); Docker Compose must already work. Create the age recipient on the restore machine and keep the private key safe there. Set up a dedicated SSH access limited to the backup target; its key lives protected on the host, independent of the age key.
2. `sudo install -m 600 -o root -g root deploy/backup.env.example /etc/wobble-beach-backup.env`. Put values only in this file, without shell expressions (optional double quotes are allowed). The example file holds only key names. Do not use `source`.
   - `BACKUP_DIR` (required): a local directory outside the checkout, for example `/srv/wobble-beach/backups`. Empty, relative and root-resolving paths are refused. An existing directory must already have mode 700: the script never changes its permissions. A missing directory is created with mode 700.
   - `BACKUP_PRE_DEPLOY_DIR`: the folder of the pre-deploy dumps, the same as `BACKUP_DIR` of `deploy/migrate.sh`. Empty means `/srv/wobble-beach/backups`, also when `BACKUP_DIR` here is another folder.
   - `BACKUP_KEEP_DAYS`, `BACKUP_REMOTE_KEEP_DAYS`: empty means 14; `0` turns remote retention off (see above).
   - `BACKUP_TARGET`: the form `backup@nas.example:/backups/` (placeholder); the absolute path refers to the possibly restricted SFTP view and must already exist.
   - `BACKUP_SSH_KEY` and `BACKUP_KNOWN_HOSTS`: absolute paths without spaces or shell special characters, for example `/etc/wobble-beach-backup/key` and `/etc/wobble-beach-backup/known_hosts`.
   - `BACKUP_AGE_RECIPIENT`: the public recipient. `BACKUP_DEADMAN_URL`: the ping URL of the backup check; without it no alarm exists.
3. Create the separate `known_hosts` after comparing the host key independently with the storage operator, and protect it as root-owned; an unchecked `ssh-keyscan` alone confirms no key. The run sets `StrictHostKeyChecking=yes` and `BatchMode=yes` and ignores the general SSH configuration. Check key changes in a controlled way; never turn the check off.
4. Create the directory set in `BACKUP_DIR`, for example `sudo install -d -m 700 /srv/wobble-beach/backups` (on Eve: `/var/backups/wobble-beach`). `sudo install -m 644 deploy/wobble-backup.service deploy/wobble-backup.timer /etc/systemd/system/`. Adjust the checkout path in the service file if needed. The configuration must be a regular, root-owned file with mode 600 outside the checkout. `BACKUP_CONFIG_FILE` allows another absolute configuration path under the same rules.
5. `sudo systemctl daemon-reload && sudo systemctl start wobble-backup.service`. Check the exit code and `sudo journalctl -u wobble-backup.service`, confirm both encrypted files on the target and decrypt them once off the host. Only then run `sudo systemctl enable --now wobble-backup.timer`. `systemctl list-timers wobble-backup.timer` must show the next daily run; `Persistent=true` catches up a missed run. The run holds a kernel lock on `.backup.lock` (released at process exit; the file may stay). After taking the lock, a start removes only incomplete `.partial` files with this script's exact names; normal exit and HUP/INT/TERM clean up this run's incomplete file. The unit stops a run still active after its 30-minute start timeout; SSH uses a 30-second connect timeout and keepalives every 30 seconds with at most three unanswered probes, so a stalled link does not stay active forever.

A deploy with a migration still needs the **extra pre-deploy dump from `deploy/migrate.sh`** ([Database migrations](#database-migrations)). The daily backup does not replace this step; the migration script and its gzip format are unchanged.

### Rehearse a dump restore

On a controlled restore machine, decrypt a chosen `.dump.age` with the age key kept there. The plaintext file and the scratch database hold account data: limit access and delete them afterwards. Run in a private working directory outside the checkout; throwaway values only, own container, no production volumes, no published port:

```sh
umask 077
age --decrypt -i /secure/backup-identity.txt -o rehearsal.dump 'backup-<UTC>-<pid>.dump.age'
docker run -d --name wobble-backup-scratch --network none \
  -e POSTGRES_USER=wobble -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=scratch postgres:16-alpine
# Before the restore: pg_isready must exit 0.
docker exec wobble-backup-scratch pg_isready -U wobble -d scratch
docker exec -i wobble-backup-scratch pg_restore --exit-on-error --no-owner --no-privileges \
  -U wobble -d scratch < rehearsal.dump
docker exec wobble-backup-scratch psql -U wobble -d scratch -c 'SELECT count(*) FROM schema_migrations'
docker rm -f -v wobble-backup-scratch
rm rehearsal.dump
```

Then, for a full start rehearsal, check migrations and journal replay with an isolated API and a **copy of the current journal** before any traffic is allowed; procedure and lock rules are in [Account operations and restore](account-operations.md#separate-deletion-journal-and-restore). An old journal copy next to the dump does not replace the current revocation state.

## Restore after a loss

These steps put a backup back into the live database. Read the whole section before you start. Rules:

- A restore loses every write made after the dump.
- **Never run `journal-init.mjs` on a server that had a journal.** The deletion journal is never re-initialised and never taken back to an older state. The API replays the current journal at each start, so accounts deleted after the dump are deleted again ([Separate deletion journal and restore](account-operations.md#separate-deletion-journal-and-restore)).
- Run every command in one root shell on the server, in `/srv/wobble-beach/repo`. Stop at the first result that differs from the one written here.

Tried on 2026-12-31 with test data: a local Docker project built from this Compose file, dumps made by `deploy/backup.sh` and `deploy/migrate.sh`; the restore on the same server with both kinds of dump, the way back after a failed load, the restore with empty volumes, and steps 1 to 4 of the manual copy. **Not tried:** a real production backup, a second machine, the transfer to and from the real backup storage (SFTP and `scp`), the `deploy/deploy.sh` commands named below, the systemd units and the rebuild of the server settings.

### Which dump

| Backup | Made by | Where | Load with |
|---|---|---|---|
| Daily dump, on the server | `deploy/backup.sh` | `BACKUP_DIR` of `/etc/wobble-beach-backup.env` (Eve: `/var/backups/wobble-beach`), `backup-<UTC>-<pid>.dump` | step 9a |
| Daily dump, off the server | `deploy/backup.sh` | backup storage, `backup-<UTC>-<pid>.dump.age` | [fetch it](#fetch-the-off-server-copy), then step 9a |
| Dump before a deployment | `deploy/migrate.sh` | `/srv/wobble-beach/backups`, `pre-deploy-<UTC>.sql.gz` | step 9b |

The daily journal copy (`…-journal.jsonl`) is only for a server whose journal is lost ([New server](#new-server)).

### Restore on the same server

The deletion journal is still in its volume and stays there.

If a migration of the last deployment caused the damage, first run `deploy/deploy.sh rollback` (you see `Rollback done.`). Otherwise the current `api` image applies the same migration again at step 10. Read the [limits of a rollback](#scripted-deployment) before.

1. Go to the checkout. You see no output.
   `cd /srv/wobble-beach/repo`
2. Name the dump file. You see no output.
   `DUMP=/var/backups/wobble-beach/backup-<UTC>-<pid>.dump`
3. Check the file. You see one line with a size above 0.
   `ls -l "$DUMP"`
4. Stop the daily backup. You see no output.
   `systemctl stop wobble-backup.timer`
5. Stop the application. Players cannot reach the game from now on. You see `Stopped` for `web` and `api` (on a new server: no output).
   `docker compose -f deploy/docker-compose.yml stop web api`
6. Start the database. You see `Healthy`.
   `docker compose -f deploy/docker-compose.yml up -d --wait db`
7. Put the old database aside. You see `ALTER DATABASE`.
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d postgres -c 'ALTER DATABASE wobble RENAME TO wobble_before_restore'`
8. Create an empty database. You see no output.
   `docker compose -f deploy/docker-compose.yml exec -T db createdb -U wobble wobble`
9. Load the dump with **one** of these. You see no output.
   - 9a, daily dump (`.dump`):
     `docker compose -f deploy/docker-compose.yml exec -T db pg_restore --exit-on-error --no-owner --no-privileges -U wobble -d wobble < "$DUMP"`
   - 9b, dump before a deployment (`.sql.gz`):
     `( set -o pipefail; gzip -dc "$DUMP" | docker compose -f deploy/docker-compose.yml exec -T db psql -q -o /dev/null -v ON_ERROR_STOP=1 -U wobble -d wobble )`
10. Start the API on a spare port that the edge does not serve. It runs the migrations and replays the current journal. You see `Healthy`.
    `API_PORT=18093 docker compose -f deploy/docker-compose.yml up -d --wait --no-deps --no-build api`
11. Check readiness. You see `"status":"ok"`, `"database":true` and `"cloud":true`. With `"cloud":false`, stop here and read the API log.
    `curl -s http://127.0.0.1:18093/healthz`
12. Check the data. You see a number of accounts that you expect.
    `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -c 'SELECT count(*) FROM accounts'`
13. Open the game again, on the normal ports. You see `Healthy` for `api` and `web`.
    `docker compose -f deploy/docker-compose.yml up -d --wait --no-build api web`
14. Start the daily backup again. You see no output.
    `systemctl start wobble-backup.timer`
15. Within 14 days, when the game is in order, delete the old database. It holds account data. You see no output.
    `docker compose -f deploy/docker-compose.yml exec -T db dropdb -U wobble wobble_before_restore`

Also delete every dump file that you copied to the server for this restore.

### If step 9 fails

Go back to the old database, which step 7 put aside:

1. Remove the half-filled database. You see no output.
   `docker compose -f deploy/docker-compose.yml exec -T db dropdb -U wobble wobble`
2. Name the old database back. You see `ALTER DATABASE`.
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d postgres -c 'ALTER DATABASE wobble_before_restore RENAME TO wobble'`

Then do steps 13 and 14 above.

### Fetch the off-server copy

On the restore machine that holds the age key, in a private directory outside the checkout:

1. Protect new files. You see no output.
   `umask 077`
2. Fetch the dump. You see `Fetching … 100%`.
   `sftp backup@nas.example:/backups/backup-<UTC>-<pid>.dump.age .`
3. Decrypt it. You see no output.
   `age --decrypt -i /secure/backup-identity.txt -o restore.dump 'backup-<UTC>-<pid>.dump.age'`
4. Make a private directory on the server. You see no output.
   `ssh eve 'install -d -m 700 /root/restore'`
5. Copy the file to it. You see the file name and `100%`.
   `scp -p restore.dump eve:/root/restore/`
6. Delete the plain file here. You see no output.
   `rm restore.dump`

Then use `DUMP=/root/restore/restore.dump` in step 2 above. `backup@nas.example:/backups/` stands for your `BACKUP_TARGET`.

### New server

The old server and its journal volume are gone. You need the server settings ([Server settings](#server-settings)), the newest daily dump **and** the newest journal copy from the backup storage. Fetch and decrypt both as above (`…-journal.jsonl.age` becomes `journal.jsonl`). The copy can miss deletions made after it was taken: read the rule for that case in [Separate deletion journal and restore](account-operations.md#separate-deletion-journal-and-restore) before you open the game. Keep DNS pointed away from the new server, or the edge snippet not imported, until step 13.

Meet the VPS prerequisites at the top of this page, clone the checkout to `/srv/wobble-beach/repo`, put `deploy/.env` back, and copy `restore.dump` and `journal.jsonl` to `/root/restore`. Then:

1. Go to the checkout. You see no output.
   `cd /srv/wobble-beach/repo`
2. Build the images. You see `Built` for `api` and `web`.
   `docker compose -f deploy/docker-compose.yml build api web`
3. Put the journal copy into the empty volume, before the API starts for the first time. You see no output. `File exists` means that the volume already has a journal: keep that one and go on.
   `docker compose -f deploy/docker-compose.yml run --rm --no-deps -T api sh -c 'umask 077; set -C; cat > /var/lib/wobble-deletions/journal.jsonl' < /root/restore/journal.jsonl`
4. Check it. You see the same two numbers as for `wc -l -c < /root/restore/journal.jsonl`. If they differ, and only now, before the first API start, remove the file that you just wrote with `docker compose -f deploy/docker-compose.yml run --rm --no-deps -T api rm /var/lib/wobble-deletions/journal.jsonl` and do step 3 again.
   `docker compose -f deploy/docker-compose.yml run --rm --no-deps -T api sh -c 'wc -l -c < /var/lib/wobble-deletions/journal.jsonl'`

Go on with [Restore on the same server](#restore-on-the-same-server), steps 2 to 13 with `DUMP=/root/restore/restore.dump`, without the rollback and without step 4. Then run `deploy/deploy.sh --no-pull` (it sets the quick-match build list), set up the [TURN relay](#turn-relay) if you use it, install the [daily backup](#daily-backup) again, and do step 15 later.

### Server settings

The backups hold the database and the deletion journal. They do not hold the settings. Keep a current copy of these in a password manager, and update it after each change:

- `deploy/.env`
- `/etc/wobble-beach-backup.env`
- the age private key (without it, no off-server backup can be read)
- the SSH key for the backup storage

On the same server, an earlier `deploy/.env` is in `/srv/wobble-beach/backups/env-<UTC>`: copy it back with `install -m 600 /srv/wobble-beach/backups/env-<UTC> deploy/.env`, then recreate the API with `docker compose -f deploy/docker-compose.yml up -d --no-deps api`.

On a new server, write the copy to `deploy/.env` with mode 600. Then change `TURN_EXTERNAL_IP` (and `TURN_URLS` if it holds an address) to the new server.

Without a copy, start from `deploy/.env.example` and make new values:

- `POSTGRES_PASSWORD`: any new one, set before the first start.
- `PUBLIC_ORIGIN` and `SMTP_*`: see [Mail delivery](account-operations.md#mail-delivery); make a new sending key.
- `MATCH_VERIFY=1` and `ECONOMY_LIVE=1` as in production, `RANKED_TURBO` as last decided.
- `TURN_*` and `CLOUDFLARE_*`: see [Cloudflare relay](#cloudflare-relay-3004) and [TURN relay](#turn-relay).
- `HEALTHCHECK_*`: copy the ping URLs from the monitoring service.

The backup settings, its SSH access and the host key check are made again with the installation steps of [Daily backup](#daily-backup). The edge snippet, the timers and the scripts are in the repository.

### Copy a backup off the server by hand

Use this when the daily run stops with `journal copy failed`: the dump is then in `BACKUP_DIR`, not yet encrypted. Run as root in `/srv/wobble-beach/repo`:

1. Name the newest dump. You see no output.
   `DUMP=$(ls -t /var/backups/wobble-beach/backup-*.dump | head -n 1)`
2. Copy the journal with a one-off container. You see no output.
   `( umask 077; docker compose -f deploy/docker-compose.yml run --rm --no-deps -T api cat /var/lib/wobble-deletions/journal.jsonl > "${DUMP%.dump}-journal.jsonl" )`
3. Encrypt the dump, with `BACKUP_AGE_RECIPIENT` from `/etc/wobble-beach-backup.env`. You see no output.
   `age -r <recipient> -o "$DUMP.age" "$DUMP"`
4. Encrypt the journal. You see no output.
   `age -r <recipient> -o "${DUMP%.dump}-journal.jsonl.age" "${DUMP%.dump}-journal.jsonl"`
5. Open the backup storage, with `BACKUP_SSH_KEY`, `BACKUP_KNOWN_HOSTS` and the host of `BACKUP_TARGET`. You see `sftp>`.
   `sftp -i <key> -o UserKnownHostsFile=<known_hosts> backup@nas.example`
6. Send both files with one `put` each to the directory of `BACKUP_TARGET`. You see `100%` for each.
   `put /var/backups/wobble-beach/<file>.age /backups/`

## Database migrations

Migrations are SQL files in `packages/server/migrations/`, forward only, with no down path. `migrate()` applies new files in name order, each in its own transaction and under an advisory lock. `schema_migrations` stores a SHA-256 checksum per applied file; if an applied file changes later, `migrate()` stops before any further change with an error naming the file. Rows from before the checksum column get their checksum from the current file (after the first run of this version).

Rules:

- Never change an applied migration, not even its comments. Fixes go into a new file with the next number.
- Expand and contract in separate releases. Release N may only expand: new tables, new columns with a default or NULL, new indexes. Old and new API images must both run on the schema after release N (the old image runs briefly during the update). Drops, renames and `SET NOT NULL` without a default come in release N+1 at the earliest, when no image reads the old form.
- Change data in a migration only when necessary, and so that a retry after a rollback of the same transaction gives the same result.
- Migrations never create, replace or reinitialise the deletion journal. The journal lives in its own volume, not in the database.

Update with a new migration: run `deploy/deploy.sh` as for every update ([Scripted deployment](#scripted-deployment)). Its order: tag the running images as rollback targets, build `api` and `web`, run `deploy/migrate.sh`, recreate and check health. `--no-migrate` skips only the migration step.

Do not build by hand first. With the containerd image store (default on new Docker 29 installations), a build that moves `:latest` deletes the running container's image if it has no other tag; the container keeps running, but `docker image inspect` and `docker tag` on its image ID fail ("No such image"). (The classic overlay2 store keeps it as an untagged image.) So `deploy.sh` sets the rollback tags before the build. The old procedure here (first `docker compose build`, then `deploy/migrate.sh`, then `deploy.sh`) lost the rollback images on Eve this way on 2026-11-13 and on 2026-11-22 (#1392).

`deploy/migrate.sh` first writes a gzip dump (`pg_dump`, database only) to `${BACKUP_DIR:-/srv/wobble-beach/backups}` and checks it: `gzip -t` and the last line `-- PostgreSQL database dump complete`, which `pg_dump` writes only for a complete dump. An empty or aborted dump lacks this line; the script then deletes the file and exits with code 3 before any migration (a size check is not enough: gzip makes about 20 bytes even from empty input). Then it runs `node dist/migrate.mjs` in the new `api` image (no `tsx` or source files there; `pnpm migrate` is for the development checkout only). The script needs a running, healthy `db`, otherwise it stops with a clear message; it never creates or recreates `db`. If the `db` check or the dump fails, it exits with code 3 and migrates nothing. If a migration fails, it exits with an error code and a line naming the file; the database stays unchanged and the running `api` container stays on the old image. `deploy.sh` then reports `dump failed` or `migration failed` and stops before changing `deploy/.env` or recreating a container; it points `:latest` back at the running image and removes this run's rollback tags, so `deploy.sh rollback` still reaches the release before. Fix the cause and run `deploy.sh` again.

Retention: every deployment writes a dump. After this run's dump is checked (before the migration), `migrate.sh` keeps at most `KEEP_DUMPS` dumps (default 3, by the timestamp in the name, the current run's included) and deletes every other dump older than 14 days (`KEEP_DUMP_DAYS`, by modification time), so after a deployment no older dump holds data of deleted accounts. The current run's dump always stays. Between two deployments the [daily backup](#daily-backup) deletes pre-deploy dumps older than 14 days. Only files named exactly `pre-deploy-YYYYMMDDTHHMMSSZ.sql.gz` are candidates; other files in the directory (such as the `env-*` backups of `deploy/.env`) stay untouched. Without a new dump (code 3) nothing is deleted. If deletion fails, the script warns and continues. Copies elsewhere are not this script's concern.

`api` still runs `migrate()` at start; after the script it finds nothing to do. If the script was skipped and a migration fails, the log shows `migration <file>: failed, rolled back: …. The API does not start until this is fixed.`. `unless-stopped` then keeps restarting the container, deliberately: `on-failure` would not bring `api` back after a host reboot.

### Repeat migration 060 after an older server (#3101)

Migration 060 sets the number of won Bonus Run matches of each profile. A server from before #3101 (version 0.39.0 and older) does not know this number: each match it counts for a profile removes the number of that profile. The old server still runs between `deploy/migrate.sh` and the new `api` container, and again after a rollback.

So run the SQL of 060 once more:

- after the first deployment with migration 060, when `deploy/deploy.sh` has ended without an error, so the new `api` is healthy and the old one has stopped
- after every later deployment that follows a rollback to such an older server

```sh
cd /srv/wobble-beach/repo
docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -v ON_ERROR_STOP=1 -1 \
  -c 'LOCK TABLE achievement_progress IN SHARE ROW EXCLUSIVE MODE' -f - < packages/server/migrations/060_run_wins.sql
```

Good: `LOCK TABLE`, then `INSERT 0 <number of profiles>`. The command sets the number from the settled matches and never adds to it, so a second run is harmless. Its lock holds matches back that settle at that moment, so none is lost. After an error nothing has changed; run it again. Do not run it while the older server is still up.

Migration 015 (`015_drop_account_snapshots.sql`) is destructive and forward only: it dropped the table `account_snapshots` with all rows. Older API images expect this table, so a rollback to an image from before 015 is impossible.

Rollback: an old image runs on the new schema as long as the release rule was kept (exception: migration 015, see above). A data rollback from a dump loses all writes since the dump. To restore, follow [Restore after a loss](#restore-after-a-loss).

Migrations that add a `CHECK` constraint or a recreated check (039, 042, 043) hold an exclusive lock on the table while they verify all rows. That is fine for the small tables there. On a large table, create the check `NOT VALID` and run `VALIDATE CONSTRAINT` in a separate file. `CREATE INDEX` blocks writes only while it builds.

`api` environment for invites (#1703), each empty = default: `REFERRAL_GOLD` (gold per side, 200), `REFERRAL_GAMES` (verified games of the invited account before the payout, 3), `REFERRAL_TTL_DAYS` (days a guest device keeps its first code, 30). `deploy/docker-compose.yml` passes all three from `deploy/.env`; a change takes effect only when the container is recreated. Validation (non-positive-integer values stop the API start), the privacy-page note on 30 days, routes and rules: `docs/accounts.md`, section on inviting friends (configuration).

### Roll back across version 2 of the Bonus Run rules (#3094)

A server from before #3094 cannot settle an open Bonus Run match after match 18 that was issued with rule version 2. A client from before it drops such a match when it is stored on the device, and the run starts that match again.

### Match verification (`MATCH_VERIFY`, #1078 slices 2 and 3)

The `api` variable `MATCH_VERIFY` controls the routes `/account/matches/…` (tickets, join, result check, checkpoints, ticket state, ranked pass) and the shadow-ledger routes: only `1` registers them; any other value or none leaves them out (`404`). Only with `MATCH_VERIFY=1` does a sweep every 30 s decide due online tickets. Code default: off. **Production: `MATCH_VERIFY=1`, set on Eve since 2026-11-24.** Without it there, the ranked card shows an error, ranked search fails and no new ranked results appear (there is no ranked match without verification): ratings and leaderboard stand still, and an account without a ranked result reads `{ "rating": null }` (`GET /account/rating` stays registered). The client (#1329) uses the routes for online matches between two signed-in players: ticket before the handshake, checkpoints, log and ticket state. If the ticket route answers `404`, the client stops asking for ten minutes and the online match runs as without verification. The ranked queue (#1330) needs the routes too. `deploy/docker-compose.yml` passes it from `deploy/.env` (no entry = empty = off); a change takes effect only when the container is recreated. Routes and limits: `docs/accounts.md`, section on match tickets and result verification.

`ECONOMY_LIVE` (#1346) belongs here too: only the value `1` opens the server economy at start and makes `GET /account/economy/:profileId` return numbers, and only while an epoch is open; otherwise the route answers `{ "live": false }`. If opening fails, the API starts closed and logs the reason. Do not unset it while an epoch is open: there is no rollback (#2156), so the API then refuses to start, logs `economy switch missing: …` and exits; the restart policy retries until `ECONOMY_LIVE=1` is back. **Production: `ECONOMY_LIVE=1` (with `MATCH_VERIFY=1`), set on Eve since 2026-11-26.** Check: `curl -s https://wobble-beach.gg/api/healthz` shows `"economy":"live"` (open epoch) or `"economy":"closed"` (opening failed or postponed; reason in the API log). Code default: off. A change goes into `deploy/.env`, then recreate the `api` container. Description: `docs/accounts.md`, section on reading the economy. With an open epoch it also fences the saves and sends `/v3` clients `426` (save fence, also in `docs/accounts.md`).

### Ranked Turbo (`RANKED_TURBO`, #2926)

The `api` variable `RANKED_TURBO` opens Ranked Turbo: only `1` turns it on, any other value or none leaves it off (the default). It needs `MATCH_VERIFY=1`. Off, every ranked pass is Classic and no reply names a mode, so ranked works as before migration 056, for old and new clients. The switch does not decide how a match is rated: the server reads the mode from the stored ticket, so a Turbo ticket that is still open when the switch goes off is booked as Turbo. A change goes into `deploy/.env`, then recreate the `api` container. Check with `curl -s https://wobble-beach.gg/api/leaderboard`: the reply has the field `mode` only while the switch is on.

Migration `056_turbo_ratings.sql` adds the table `turbo_ratings` and the column `rating_changes.mode` (default `classic`). It changes no row of `ratings`, and an older API image runs on the new schema.

Rollback to an API image from before 056. An older image does not know the mode and would book an open Turbo ticket into the Classic rating, so keep this order:

1. Remove `RANKED_TURBO` from `deploy/.env` and recreate the `api` container. No new Turbo ticket can start now.
2. Run this query until `waiting` and `parked` are both 0:

   ```sql
   SELECT count(*) FILTER (WHERE settlement_parked_at IS NULL) AS waiting,
          count(*) FILTER (WHERE settlement_parked_at IS NOT NULL) AS parked
   FROM match_tickets
   WHERE ranked AND status = 'open' AND (rules->>'turbo')::boolean
     AND (evidence_at IS NOT NULL OR expires_at > extract(epoch FROM now()) * 1000);
   ```

   `waiting` normally reaches 0 after at most 24 h 10 min: a ticket without evidence expires 24 h after its issue, and one with evidence is decided at most 10 min after its first evidence. An expired ticket without evidence can never be settled. It keeps the status `open` for good, so the query leaves it out; do not wait for a plain count of open tickets.

   `parked` does not fall on its own, because the sweep skips these tickets. Repair the fault and release each one as described in [Account operations](account-operations.md#parked-match-settlements), while the current image still runs. If one cannot be repaired in time, you can roll back with it: images with migration 051 leave a parked ticket alone. Do not release it until an image with migration 056 runs again, or the older image books it as Classic.

3. Run `deploy/deploy.sh rollback`.

If Turbo was never on, only step 3 is needed. After the rollback the Turbo ratings stay in the database and are used again by the next image that knows them; deleting an account still removes them (FK cascade). One side effect: the older image does not read `rating_changes.mode`, so a Turbo duel counts as activity for the Classic leaderboard while it runs, and an account whose Classic rank was inactive can be listed again.

## Scripted deployment

`deploy/deploy.sh` runs on Eve in the repository (`/srv/wobble-beach/repo`), never in CI. The maintainer starts it by hand; there is deliberately no automatic deployment on merge. It prints no environment values and no expanded Compose config, and it does not touch `db`, the deletion journal volume or Caddy.

```sh
cd /srv/wobble-beach/repo
deploy/deploy.sh             # default run
deploy/deploy.sh --no-pull   # deploy the checked-out state
deploy/deploy.sh --no-rollback  # reset nothing on failure
deploy/deploy.sh --no-migrate   # without the dump and migration step (deploy/migrate.sh)
deploy/deploy.sh rollback    # start the last rollback image again (and set the matching quick-match list)
deploy/deploy.sh edge-diff   # compare the edge snippet with the repository
```

Steps of `deploy`:

1. Stops if `db` is not running, another deployment runs (lock `/tmp/wobble-beach-deploy.lock`) or the repository is not on `main`. Before any Git or image change, it checks that the image IDs of all running `api` and `web` containers still resolve locally. If an image is missing, the default call stops with the service name before it sets tags, builds, changes `deploy/.env` or recreates containers. With `--no-rollback` it instead logs `no rollback image` once per affected service and continues with the build, the build ID write and the recreate. Available images still get rollback tags; services without a running container are created without one, as before.
2. Sets `git tag deploy-<UTC-timestamp>` on the running state, then runs `git fetch` and `git merge --ff-only origin/main`. No checkout, no detached HEAD.
3. Adds the tag `rollback-<timestamp>` to the images of the running `api` and `web` containers. Only the newest tag per image stays (`KEEP_ROLLBACK`, default 1).
4. Builds `api` and `web`. If the build fails, everything still runs unchanged.
   Then it runs `deploy/migrate.sh` (dump, migrations in the new `api` image; see [Database migrations](#database-migrations)), except with `--no-migrate`. If the dump or a migration fails, it stops; the old containers keep running, `deploy/.env` stays unchanged, and this run's rollback tags are removed.
   Then the script reads the new client's build ID from the web image (file `/etc/wobble-build-id`, read with `docker run --rm --entrypoint cat`; the build writes it from the same `buildId()` in `vite.config.ts`, so there is no second hash in the shell) and writes it as `SIGNAL_BUILD_IDS` into `deploy/.env`. See [Quick-match guard on deploy and rollback](#quick-match-guard-on-deploy-and-rollback).
5. Recreates first `api`, then `web` with `up -d --no-deps --no-build` and waits up to 120 s each (`HEALTH_TIMEOUT`) for Docker status `healthy` plus an HTTP check: API `GET /healthz` answers 200, so the database answers (the same path as the Compose healthcheck); web `GET /` answers 200.
6. On failure it resets the recreated services in reverse order to their `rollback-<timestamp>` image (`docker tag … :latest`, then `up -d --no-deps --no-build --force-recreate`) and exits with an error. Applied migrations stay in the database; the message says so. Before that it resets `SIGNAL_BUILD_IDS` to the build ID of the old web image.
7. Only after a successful deployment it trims the `rollback-*` tags to `KEEP_ROLLBACK` (default: 1). Then `docker builder prune -f --keep-storage 4GB` removes the least recently used build cache until at most 4 GB stay. This cache prune is host-wide: on Eve only Wobble builds images.

   `docker image prune -f --filter label=com.docker.compose.project=wobble-beach` then removes only untagged, unused images of the Compose project `wobble-beach`; images of other projects on the host stay untouched.

   A failing cleanup command only warns; the healthy deployment stays and the other command still runs. Failed deployments and both rollback paths do no cleanup; there is no cron job or systemd timer for it.

Limits:

- Settings in `deploy/.env` reach the API only if `deploy/docker-compose.yml` passes them in the `environment:` block of the `api` service (`NAME: ${NAME:-}`). A variable missing there has no effect and reports no error. `tests/unit/deploy/env-wiring.test.ts` fails if the API configuration reads a variable that Compose does not pass (except `PORT` and `HOST`, with the reason in the test), or if this file names a `deploy/.env` variable that Compose does not know. So a new server variable goes into Compose and into `deploy/.env.example`.
- Every recreate of `api` drops all signaling WebSockets. No zero downtime, no second replica. Deploy at times with few open rooms.
- The rollback swaps images only. It does not undo database migrations or stored saves. After a data format change (see above: ball equipment, the server economy going live) do not go back to an old API image; use `--no-rollback` and fix forward. The deletion journal is never touched; see [Account operations](account-operations.md).
- `deploy.sh` runs as the version from before its own `git pull` (step 2). A deployment that brings a new step in `deploy.sh` does not run that step yet; only the next run does. On 2026-11-24 the migration step with its dump did not run for this reason; the migrations ran when the `api` container started.
- The rollback depends on the local Docker images. `docker image prune -a` also deletes tagged images that no container uses; after that there is no rollback image.
- The automatic cleanup uses no `-a` and keeps the current and retained rollback images. Manual tags outside `rollback-*` are never removed automatically; delete them by hand when needed. The project name in the image filter matches `name: wobble-beach` in the Compose file.

Missing images (running containers whose image IDs Docker can no longer resolve, cause: the containerd image store, see [Database migrations](#database-migrations)): `deploy/deploy.sh --no-pull --no-rollback` covers this case. It writes the new web image's build ID as `SIGNAL_BUILD_IDS` and recreates `api`, then `web`, checking health before each next step. An image rollback after destructive migrations stays excluded; the limits above apply.

### Quick-match guard on deploy and rollback

After every deployment the build ID list (`SIGNAL_BUILD_IDS`, see [Signaling sockets](#signaling-sockets)) holds exactly the ID of the newly built client. The script writes it into `deploy/.env` (not a variable for the call only, so a later manual `docker compose up -d api` keeps it and it survives a host reboot). The writer prints no value, replaces only this one line, keeps mode 600 and makes a backup under `/srv/wobble-beach/backups` before each change (mode 600, only the newest stays (`KEEP_ENV_BACKUPS`, default 1); path via `ENV_BACKUP_DIR`). If the value does not change, the script writes nothing.

- Effect: after a deployment, a tab on the previous build cannot quick-match until it reloads (`bad-request`). Running rooms and code rooms are not affected.
- `deploy/deploy.sh rollback` sets the list to the build ID of the web image it rolls back to, before it recreates `api`. So rolled-back clients still find opponents. If the rollback image carries no build ID (images from before this change), the script empties the list and says so in the log line (`old image … clearing SIGNAL_BUILD_IDS`). Empty means: any well-formed ID is allowed.
- Turn off: `SIGNAL_BUILD_GUARD=off` in `deploy/.env`. Only the script reads this variable (Compose does not pass it). It then empties `SIGNAL_BUILD_IDS` on every deployment and rollback. Default: on. To turn it on again, remove the line or set `on`; the next deployment sets the ID.
- **Unsafe in production:** with `SIGNAL_BUILD_GUARD=off` or an empty `SIGNAL_BUILD_IDS`, clients may use invented build IDs and fill the quick-match queue with them (64 keys in total, 2 per address). The API start does not refuse this setting. Keep the guard on in production; this risk also applies after a rollback to an old image without a build ID.
- Setting a value in `SIGNAL_BUILD_IDS` by hand is not intended; the next deployment overwrites it.
- Check the build ID of the running web image: `docker run --rm --entrypoint cat wobble-beach-web:latest /etc/wobble-build-id`. It is also in the client bundle (`grep -l <id> dist/assets/*.js` in the image under `/srv/assets`).

### Compare the edge snippet with the repository

The repository snippet `deploy/caddy/wobble-beach.fun.caddy` is only a template; the live one is `/etc/caddy/wobble-beach.fun.caddy` on Eve. Compare on Eve without changing anything:

```sh
deploy/deploy.sh edge-diff
# or from outside:
ssh eve 'cat /etc/caddy/wobble-beach.fun.caddy' | diff -u - deploy/caddy/wobble-beach.fun.caddy
```

A difference is not a repository bug as long as the maintainer has not resolved it. The script never changes Caddy. Snippet changes stay manual: copy the file, validate the full Caddy configuration, reload `edge-caddy`. Touch only the Wobble snippet; the shared Caddyfile also belongs to another project.

### Edge logging and exceptions outside the snippet (#1401)

- The snippet has one site block for `www.wobble-beach.gg` (`http://` and `https://`). A site block without `log` keeps its hosts out of the edge's default access log, also for the automatic port 80 redirect.
- On 2026-11-23 two changes were made outside the snippet: the global block of the shared `/etc/caddy/Caddyfile` contains `log default { exclude http.log.access }`, so requests for hosts without a site block (bare IP, scanner subdomains) are not logged. The edge compose file (other project) limits the edge container's log to json-file, 10 MiB × 3 files.
- Both files belong to the other project's repository; its next push or sync can overwrite them. The changes must be adopted there.
- Check:

```sh
docker inspect edge-caddy --format '{{json .HostConfig.LogConfig}}'
docker exec edge-caddy caddy adapt --config /etc/caddy/Caddyfile | grep -c '"http.log.access"'
```

### Client address: check `trusted_proxies` at the edge (#1867)

The per-address limits (quick match, preview, quotas) read the client address from `X-Forwarded-For`, which holds only if each stage trusts only its predecessor: the edge Caddy sets `X-Forwarded-For` from the TCP peer, the `web` Caddy trusts private addresses (`trusted_proxies static private_ranges` in `deploy/Caddyfile`), the API trusts `TRUST_PROXY=loopback,uniquelocal`. Two conditions lie outside this repository, and nothing checks them automatically:

- The shared `/etc/caddy/Caddyfile` (other project) must not set a global `trusted_proxies` that includes public addresses. Otherwise the edge accepts a forged `X-Forwarded-For` from the client.
- `web` and `api` must listen on loopback only. Otherwise a client reaches `web` directly from the network and sets the address itself.

Check on Eve after every change to the shared Caddyfile or to `WEB_PORT`/`API_PORT`, and before every release:

```sh
# 1. Edge: good: no output. If there is a line, it may name only private ranges (10.0.0.0/8, 172.16.0.0/12,
#    192.168.0.0/16, 127.0.0.0/8, fc00::/7, ::1/128). Stop at 0.0.0.0/0, ::/0 or a public range.
docker exec edge-caddy caddy adapt --config /etc/caddy/Caddyfile | grep -o '"trusted_proxies":{[^}]*}'
# 2. Ports: good: exactly the lines 127.0.0.1:8092 and 127.0.0.1:8093 (or WEB_PORT/API_PORT), none with 0.0.0.0, [::] or *.
ss -ltn | grep -E ':(8092|8093)\b'
```

A stop in step 1 is fixed in the other project's repository, not here; this repository never changes the shared Caddyfile. A stop in step 2 means: check the port binding in `deploy/docker-compose.yml` and `deploy/.env`, and recreate `api`/`web`.

## CI

`.github/workflows/ci.yml` exists but is disabled on GitHub on purpose (workflow id 414150659). Do not re-enable it. The gate (`pnpm gate`, see `AGENTS.md`) runs locally; there is no CI check on pull requests. The workflow file stays as a record of the intended jobs: `check` (`pnpm check`), `audit` (`pnpm audit --audit-level=high`), `images` (`docker compose build api web` with a placeholder `POSTGRES_PASSWORD`) and `scripts` (`bash -n` and `shellcheck` for `deploy/deploy.sh`). Its `uses:` lines stay pinned (see [Pin images and pnpm](#pin-images-and-pnpm)).

## Content-Security-Policy and security headers

`deploy/Caddyfile` (web) and the edge snippet send the same enforced `Content-Security-Policy`. There is no report-only policy any more. `tests/unit/deploy/csp.test.ts` fails if the two values differ, if the script hashes do not match the inline scripts, or if a header goes missing. Both files also send `X-Frame-Options: DENY`, `Permissions-Policy` (camera, microphone, geolocation, payment, usb, serial, bluetooth, hid, midi, display-capture off; tilt, gamepad and fullscreen stay on) and `Cross-Origin-Opener-Policy: same-origin`.

What the page needs:

- Scripts: the bundled module `/assets/*.js` (`'self'`) plus two inline scripts, allowed by hash: the boot loading screen in `index.html` (also copied into `de/` and `en/`) and the language switch in `public/404.html`. No `eval`. If you edit either inline script, the hash changes: the unit test then fails; compute the new `sha256-` value (base64 of the SHA-256 of the script text between the tags) and put it into both Caddy files. The JSON-LD block (`<script type="application/ld+json">`, written per language by `build/language-entries.ts`) is a data block: the browser never runs it, so `script-src` does not apply to it and it needs no hash.
- Releasing a changed inline script: visitors get one `Content-Security-Policy` header (checked with `curl -sI https://wobble-beach.gg/` on 2026-11-22), set on every response by the edge snippet's `header` block, so the value in the snippet on Eve counts, and `deploy/deploy.sh` never touches the edge. After `deploy.sh` has recreated `web`, put the new `sha256-` value into the Wobble snippet on the host (`/etc/caddy/wobble-beach.fun.caddy`), validate the full Caddy configuration and reload `edge-caddy`. Until then the game works, but the boot screen shows an empty loading line and the console reports a CSP error. The repository files carry just the current hash (`tests/unit/deploy/csp.test.ts` expects exactly one hash per inline script). Afterwards `deploy/deploy.sh edge-diff` shows no difference.
- Styles: `style="..."` attributes in screen templates (about 12 in `src/ui/screens/*.ts`, plus 7 inline SVG fills in `main-menu.ts`). This needs `style-src 'unsafe-inline'`. To drop it, move the attributes into CSS classes or custom properties set through CSSOM.
- Fonts are self-hosted (`src/styles/fonts/`, licences next to the files), so the CSP names no Google origin: `style-src 'self' 'unsafe-inline'` and `font-src 'self'`. `tests/visual/csp-fonts.spec.ts` loads the built game (`dist` and `dist-cloud`) under the snippet's policy and fails on any violation or missing font.
- Images: ball thumbnails are `canvas.toDataURL()` in `<img src>` (`render/ball-styles.ts`), so `img-src data:`.
- Network: `connect-src 'self' wss://wobble-beach.gg` covers `/api/*` and the signaling WebSocket. WebRTC STUN/TURN is not governed by CSP.
- Not governed: the JSON export is a `blob:` download link; credit links are plain navigation.

Not set: `includeSubDomains` on HSTS. Add it only after the operator confirms that every subdomain of `wobble-beach.gg` serves HTTPS. Checked on 2026-12-07 (#2133): the zone has a wildcard record (any name, for example `api.` or a random one, resolves to Eve), and Eve has a certificate only for `wobble-beach.gg` and `www.wobble-beach.gg`; other names fail the TLS handshake. `send.wobble-beach.gg` is Resend's mail name (CNAME, MX), no web host. So not every subdomain serves HTTPS.

## Request limits and timeouts

- Body size: both Caddy layers cap request bodies on `/api/*` at 4 MB (`request_body { max_size 4MB }`), above the largest API body, the 3 MiB account save (`ACCOUNT_BODY_BYTES`). The API keeps its own, tighter per-route limits.
- Web container (`deploy/Caddyfile`): global `servers { timeouts { read_header 10s  read_body 60s  idle 2m } }`. There is no `write` timeout, so the signaling WebSocket stays open (the API pings every 10 s).
- Edge snippet: `reverse_proxy` to the API uses `dial_timeout 5s` and `response_header_timeout 30s`. The WebSocket upgrade answers at once, so signaling is unaffected. Header, read and idle timeouts are global Caddy server options in the host's shared Caddyfile, which another project owns, so the snippet does not set them. Decision (2026-11-11, #781): leave the host's global timeouts as they are; only the Wobble snippet changes.

## Link previews for room links

Social networks that scrape `https://wobble-beach.gg/de/?room=CODE` or `/en/?room=CODE` get a playful challenge that names the host (the same for `/es/`, `/it/`, `/fr/`, `/pl/`, `/tr/` and `/da/`; German text for German hosts, English for everyone else). Old `/?room=CODE` links still work. The web container's Caddy (`deploy/Caddyfile`, matcher `@preview`) sends requests to `/` and the eight language paths (`/de/ /en/ /es/ /it/ /fr/ /pl/ /tr/ /da/`) with a `room` query and a known crawler User-Agent to `GET /preview?room=CODE&path=/de/` (with the requested path). For `og:url` the API accepts only `/` or a public language path; anything else falls back to `/`. Everyone else gets the normal SPA; the edge Caddy needs no change. Client IP on this hop: edge Caddy -> web Caddy -> API. The web Caddy's global `servers { trusted_proxies static private_ranges }` keeps the edge's `X-Forwarded-For` (appending the edge address) instead of replacing it, so the API's per-IP `/preview` budget (`previewPerMinutePerIp`) sees the real crawler IP; otherwise all crawlers share one bucket that anyone can exhaust. The API must trust both private hops: `TRUST_PROXY=loopback,uniquelocal` (the list form from #718); the old `TRUST_PROXY=1` would read the edge address as the client. Switch to the list before or together with this change. `tests/deploy/language-entries.mjs` asserts the header reaches the upstream.

- The host's name and UI language travel in the signaling `create` message and live only as long as the room. Unknown, expired, quick-match and nameless rooms get the generic challenge in English.
- Add a crawler to the User-Agent list in `@preview` when a network does not show the preview.
- Check locally: `curl -A facebookexternalhit/1.1 'http://127.0.0.1:8092/de/?room=CODE'` returns the preview HTML. The same URL with a browser User-Agent returns `index.html`.
- Roll out by recreating the `web` and `api` containers. Chat apps cache previews, so test with a fresh code or a debugger such as opengraph.xyz.


## Quick-match limits

Weekly events need the event-capable signaling server before the client: deploy the API first (it answers `event-info` with the canonical versioned descriptor and server time, separates event quick-match buckets and keeps event descriptors in code rooms and reconnects), then the client. On an old server event online actions show an update-required message; bot play still works. The normal playlist remains compatible. A published catalogue version is a frozen schedule (versions 2 and 3 are in the code, `packages/shared/src/weekly-event.ts`; version 1 is no longer valid): change catalogue identity/version for future rule or schedule changes, never silently reinterpret existing weeks.

The API bounds the quick-match queue (`packages/server/src/config.ts`, env overrides in `deploy/.env`):

- `SIGNAL_QUICK_KEYS` (default 64): distinct build ids that may wait at once. Beyond it a new listing gets `queue-full`.
- `SIGNAL_QUICK_PER_IP` (default 2): listings one client address (as the API sees it, `X-Forwarded-For` from the edge Caddy) may hold at once; a third gets `queue-full`. Joining a listing does not count.
- The `quick` message accepts only a build id of 12 lowercase hex characters (the client's `buildId`). Anything else gets `bad-request`.

Trade-off: players behind one shared address (CGNAT, office, school) share the cap of 2 listings, and the client does not retry on `queue-full`. Raise `SIGNAL_QUICK_PER_IP` (and recreate `api`) if such networks report failed quick matches.

## Anonymous quotas

Anyone can register a device (`POST /devices`, 10 per hour per IPv4 address or IPv6 /64), so the API bounds what unauthenticated clients can hold. Overrides go in `deploy/.env`; recreate the `api` container to apply them.

### Inactive anonymous devices

- `MAX_DEVICES` (default 50000): devices in total. Beyond it registration answers 507.
- `UNUSED_DEVICE_DAYS` (default 30): an anonymous device is deleted after this many days without an authenticated request, including its documents and tombstones. The API checks at start and then every hour. Devices linked to an account never expire. Existing devices receive a full grace period when migration 047 adds the activity timestamp.
- An additional fixed budget of 1000 registrations per day is shared by an IPv4 /24 or IPv6 /48, including IPv4-mapped addresses; the first request starts a 24-hour window, and beyond it the answer is 429 with `Retry-After` (the per-address hourly budget still applies). Budgets live in bounded process memory, reset on restart and are independent per replica. At 10000 tracked networks, new networks skip only this extra budget until a tracked window expires; existing network budgets, the hourly address limit and `MAX_DEVICES` still apply.
- Registration emits a `device-capacity-warning` at 80% of `MAX_DEVICES`, once per process until a later registration observes occupancy below the mark. The warning contains only the count and limit.

Trade-off: after 30 inactive days a guest gets 401 on the next sync and a fresh device on the next page load; the local browser save stays playable, the old cloud copy is gone. Raise `UNUSED_DEVICE_DAYS` to be more lenient. A broad network budget can also delay unrelated new guests on the same prefix; it reduces address rotation abuse without identifying a party across unrelated networks.

### Shared replays

A share (`POST /replays/share`) is at most 512 KiB, lives 30 days and costs a device 10 per hour. Devices are free, so two more ceilings apply:

- `MAX_SHARED_BYTES` (default 268435456, 256 MiB): bytes of all stored shares together, including expired rows not yet purged (they still use disk). Beyond it a share answers 507 `quota`; the hourly purge frees space.
- `SHARE_BYTES_PER_DAY_PER_IP` (default 16777216, 16 MiB): bytes one client address may share per 24 hours (a fixed window, kept in memory, cleared by an API restart). Beyond it a share answers 429 `share-quota`. IPv6 addresses count per /64, like the other per-address limits.

Trade-off: players behind one shared address share the 16 MiB (32 maximum-size shares, or hundreds of typical ones). Migration `010_shared_replay_bytes.sql` adds a `bytes` column to `shared_replays` and fills it for existing rows.

### Signaling sockets

- `SIGNAL_SOCKETS_PER_IP` (default 50): open `/signal` sockets one client address may hold. The next upgrade gets 429 until one closes. A normal player holds one socket. IPv6 socket ownership counts per /56, aggregating all 256 /64 networks in that prefix. IPv4-mapped IPv6 counts with its IPv4 address. Connect, message, join and TURN budgets still count per /64.
- `SIGNAL_SOCKETS_TOTAL` (default 2000): open `/signal` sockets in all. The next upgrade gets 429 until one closes.
- At 80% of `SIGNAL_SOCKETS_TOTAL` (1600 sockets with the default), new upgrades are admitted only while the address (same IPv6 /56 grouping) holds fewer than 2 sockets, or fewer than `SIGNAL_SOCKETS_PER_IP` if that is lower; existing sockets stay open, and below the mark the normal cap applies again. This leaves room for more addresses as the pool fills; it does not guarantee admission at the global cap. The ratio and pressure cap are constants (`SIGNAL_SOCKET_HIGH_WATER_RATIO`, `SIGNAL_SOCKET_PRESSURE_PER_IP`). Shared networks (CGNAT, office, school) and clients sharing an IPv6 /56 can open only two sockets under pressure.
- Open files: every socket uses one file descriptor. The compose file sets `ulimits: nofile` of 8192 (soft and hard) on `api`; Node 22 raises its soft limit to the hard limit at start, so the hard limit counts. Keep it well above `SIGNAL_SOCKETS_TOTAL` plus the database pool (`PG_POOL_MAX`) and headroom; a unit test checks the default cap against the file.
- `SIGNAL_BUILD_IDS` (unset by default; `deploy/deploy.sh` sets it, do not edit it by hand): the build id of the deployed client (12 lowercase hex), only the current one. When set, `quick` with any other build id is refused with `bad-request` and takes no queue slot. When empty, any well-formed id is accepted. Deploy, rollback and `SIGNAL_BUILD_GUARD=off`: [Quick-match guard on deploy and rollback](#quick-match-guard-on-deploy-and-rollback).
- Seats: `room` and `joined` carry a secret `seat` token. A seat freed by a closed socket is held for 60 seconds for its player; a `join` without the token gets `full`. A `leave` message frees the seat at once. The hold applies only while the host has said a match runs (`{"t":"match","running":true}`, sent when the match starts). In a lobby (`running:false`, sent when the room opens) a freed seat can be taken at once. A host that never sends the message (previous build) keeps the hold always.
- Liveness: the API pings every `/signal` socket every 10 seconds; a socket that sends nothing and misses the next ping is terminated, and its room partner hears `peer-left`. Browsers answer pings on their own. A paired running match (`match.running:true` from the host) is exempt from idle expiry while both ends answer. The ping interval is a constant (`SIGNAL_PING_MS`).
- A socket in no room that sends nothing for 5 minutes (`SIGNAL_IDLE_MS`, the same time a one-member room lives) is closed with code 1000 `idle`.
- A silent pair that starts no match and never relays a signal expires after `SIGNAL_IDLE_MS` (5 minutes): both sockets receive `expired` and close with code 1000 `room expired`. The timer sweeps every 10 seconds; create/join/quick and other room reads can sweep earlier. Pairing refreshes room activity; ping/pong and unrelated messages do not. After the first successful signal relay a pair stays exempt even with `running:false`, since its WebRTC link can still be active while waiting for a code-room start or rematch, and a later match can reconnect under the same code and seat token. A finished match that never relayed gets a fresh idle window. One-member rooms still expire after the idle time.

Boundary: the host declares match state, and a signal relay does not prove a working WebRTC link, so a client claiming a running match, or any pair that relayed a signal, can retain sockets. The admission cap bounds their count: at most 50 sockets (25 pairs) per IPv4 address or IPv6 /56 with default limits, including pending upgrades; under pressure new upgrades use the two-socket cap and existing sockets stay. This bounds quiet pairs by count rather than lifetime, so live WebRTC links survive long quiet periods; expiry targets silent pairs without cutting linked peers. Multiple /56 prefixes still have independent allowances. Global concurrent-upgrade overshoot and quick-match queue hardening are separate concerns.

### Players in step (#2925)

- `CLOCK_ALIGN` (default on; `0`, `off` or `false` turns it off, any other word stops the API at the start): in an online match the host waits half a round trip before its first tick, and the side that is ahead runs 2 % slower until both agree. Off means that every client is told so when it opens its signalling socket (`align`), and matches run as they did before. No new game version is needed. How it works: [online.md](online.md#both-players-in-step-2925).
- To turn it off: set `CLOCK_ALIGN=off` in `deploy/.env` and recreate `api` (`docker compose up -d --no-deps --force-recreate api`). A match that runs keeps what it began with until its player opens a new signalling socket.
- A client that hears nothing aligns. After a rollback to a server from before this switch the alignment is therefore on again, even with `CLOCK_ALIGN=off` in `deploy/.env`; only a rollback of the client removes it as well.

### Live watching (#2895)

- `LIVE_WATCH` (default on; `0`, `off` or `false` turns it off, any other word stops the API at the start): lets people watch running public matches. Off means that the server asks no player for a match, `GET /watch/matches` and `/watch` do not exist, and the clients hide the entry. No new game version is needed.
- To turn it off, for example because phones get hot: set `LIVE_WATCH=off` in `deploy/.env` and recreate `api` (`docker compose up -d --no-deps --force-recreate api`). The recreate drops the signalling, presence and watch sockets; matches that run keep their WebRTC link.
- `/api/watch` is a WebSocket like `/api/signal` and needs no proxy change. Limits are fixed: 100 spectators per match, 500 in total, 20 per client address. They count toward the API's open files beside the signalling and presence sockets. Measured load: [online.md](online.md#live-watching-2895).

### Playtest votes (#2982)

After a playtest match a player can rate the new moves and leave a comment of up to 300 characters, also without an account. The API stores one row per device in `playtest_votes`: a random number the browser made, the thumbs, the comment, the kind of controls and whether the last match was against the bot or online. It stores no account and no address. A row goes 90 days after its last change, or when the player sends an empty opinion. The table takes 50,000 rows; after that new devices get a 503 and known ones can still change theirs. An address may send 6 votes a minute and 40 an hour, and all addresses together have a total limit an hour. All limits are counted in memory only.

Since #3065 an admin sets the numbers of the moves in the game (Admin, Playtest, Numbers), without a deployment. `playtest_sets` keeps each set of numbers under a number that never changes, and `playtest_set_log` keeps who made which set active and when. Deleting an account empties its entry in the log. A vote on a set goes to `playtest_set_votes`, one row per device and set; `playtest_votes` keeps the votes on version 1 of the moves, from before the sets. Both tables follow the 90 days, and an empty vote deletes the device's rows in both.

Way back from migration 059: the three tables are additions, so an older API runs on the migrated database. It ignores the sets and plays version 1. It also neither shows, purges nor deletes the rows of `playtest_set_votes`. If the older API stays for more than a short time, empty that table by hand (`TRUNCATE playtest_set_votes`), so the privacy policy's 90 days hold. The next newer API uses the tables again; the migration does not run twice.

`PLAYTEST=off` in `deploy/.env` ends the playtest on the server; recreate the `api` container. The game then no longer offers Quick match and a room with a code on the playtest card, and the server refuses such a search or room, also from a page that was open before. It takes no votes, as with `PLAYTEST_VOTES=off`. A match that runs goes on. The playtest against the bot runs in the browser and stays, with the last set of numbers the game knows (`GET /playtest` answers `set: null`).

`PLAYTEST_VOTES=off` in `deploy/.env` stops only the votes; recreate the `api` container. The game then asks nothing and takes no vote and no change. A player who has voted still sees the link and can delete the vote; the server accepts a deletion at any time. Other stored votes stay until their 90 days are over.

Admins read the result in the game: Admin, tab Playtest. It shows the thumbs per move, the finished matches of signed-in players and the comments, 50 per page, and filters votes and comments by controls, by bot or online and by set of numbers. The Numbers page of the tab changes the numbers and lists who changed what and when. The same figures on the server (read-only):

```sh
docker compose -f deploy/docker-compose.yml exec api node dist/playtest-report.mjs
docker compose -f deploy/docker-compose.yml exec -T api node dist/playtest-report.mjs --json
```

The report lists the thumbs per move, in all and split by controls and by bot or online, then the comments. The number of matches covers only finished matches of signed-in players, split by bot or online, because a match ticket does not hold the device.

### Feedback and bug reports (#3096)

A player can rate the game, write feedback of up to 1,000 characters or report a bug, also without an account. The API stores each message in `feedback_messages` (migration 061). A message sent with the account holds the account and goes with it; every other message holds no sender, and its time is rounded down to the full hour. The server refuses such a message when it carries a login or a device key. A bug report also holds the technical data the player saw and an unchanged copy of the replay of the last match, with the names of its players.

Messages and replays go after 180 days (hourly purge, also while the form is off). Limits: 50,000 messages, then a 503; 6 messages a minute and 40 an hour per address, 200 a day per network (IPv4 /24, IPv6 /48), 600 an hour and 2,000 a day in total. A replay may have 512 KB, and all kept replays together 200 MB: beyond that the oldest replays go and their reports stay. Replays are also limited to 4 MB a day per address, 8 MB per network and 40 MB in total; a report over a limit is stored without its replay. The counters live in memory only, and no address is stored or logged.

`FEEDBACK=off` in `deploy/.env` turns the form off; recreate the `api` container. Admins still read the old messages.

Way back from migration 061: the table is an addition, so an older API runs on the migrated database. It does not purge the table. If the older API stays for more than a short time, delete the old rows by hand (`DELETE FROM feedback_messages WHERE at < now() - interval '180 days'`).

### Presence sockets (#2327)

- `/api/presence` is a WebSocket like `/api/signal`. The edge snippet and the web Caddyfile forward every `/api/*` path to the API with the prefix dropped, WebSocket upgrades included, so the presence socket needs no proxy change.
- Each signed-in, visible tab holds one presence socket, at most 5 per account. They count toward the API's open files (`ulimits: nofile` 8192) beside the signalling sockets and the database pool.
- The API pings every presence socket every 10 seconds and drops one that missed a ping. A socket without a valid `hello` closes after 10 seconds; new sockets are limited to 30 a minute per client address.
- Every recreate of `api` drops all presence sockets: friends read offline until the clients reconnect (backoff from 1 s up to 30 s). Limits and message sizes: [Presence in accounts.md](accounts.md#presence-2327).

### Tournaments between devices (#2892)

- A restart of `api` ends every running tournament, because the rooms live in its memory. Deploy at a time when none runs.
- `/api/tournament` is a WebSocket like `/api/signal` and needs no proxy change. Limits are fixed: 50 rooms, 1000 sockets in total and 40 per client address.

## Language entry documents

`pnpm build` and `pnpm build:cloud` generate a root entry plus a real `<lang>/index.html` for each public language (`de en es it pl fr tr da`). Each has its translated head before JavaScript runs, its own canonical URL and reciprocal alternatives for all eight languages (`x-default` points to `/`); room queries and screen fragments never enter the canonical URL. Metadata comes from the language tables through `src/config/language-meta.ts`. The root `/` is delivered in English (`ROOT_LANG`, maintainer decision 2026-12-07); after JavaScript runs it shows the URL language, else the stored one, else the browser language, else English. Without JavaScript every entry shows its own noscript text first.

The browser-free registry in `packages/shared/src/languages.ts` (re-exported by `src/i18n/registry.ts`) is the source for public language codes, their own names and entry paths. It registers `de`, `en`, `es`, `it`, `pl`, `fr`, `tr` and `da`; only entries with `public: true` are selectable, detected from browser preferences or emitted by Vite. `complete` means the catalogue has the full German key set (a unit test checks this); it does not publish it. All eight are public since 2026-11-19 (#1109), published without the screen-fit pass by the maintainer's decision. Browser detection reads the whole `navigator.languages` list in order (since slice 2), falling back to `navigator.language` when it is empty; for example, `["fr", "de"]` selects French. Startup preloading uses the same list.

Login and deletion-link requests carry the effective UI language as optional `lang`. The API accepts only public registry entries and passes the choice to the SMTP copy map (`packages/server/src/mail-copy.ts`); every account mail (subject, branded HTML, plain text) is in exactly one language. Without the field (older clients) the fallback is English; accounts store no language on the server.

To publish a further catalogue, add its loader, metadata and login email copy mapping, set `complete: true`, check it through the UI library’s locale preview, and after the fit check and maintainer approval set `public: true`, and rebuild the API and both web bundles. Before publishing those new entries, extend `deploy/Caddyfile`'s `@index path` matcher with each enabled `/<code>/` and `/<code>/index.html` so HTML keeps `no-cache`. Extend `@preview path` for the same codes when enabling crawler previews; API preview path validation and client `roomLink` derive their language directories from the public registry, so they need no separate allow-list update; the signaling preview copy must support them too. Caddy's `file_server` supplies the trailing-slash redirect once the directory exists. Rebuild/recreate the `web` container with the updated Caddyfile and bundles through the normal deploy; `@index` lives in the web container's `deploy/Caddyfile`, not the edge snippet, so the edge Caddy needs no change.

Vite keeps `base: './'`, so the root document also works under a subpath such as `/dist/index.html`; nested language entries refer to `../assets/` and parent icons. Caddy redirects `/de`, `/en` and the six other language paths to their trailing-slash directories, preserving the query. Any `…/index.html` path outside `/api/` whose segments use only letters, digits and `._~-` gets a `301` to its directory (`/de/index.html` to `/de/`, query kept; #2133), so each page has one URL. Other paths (a backslash, a control character, an empty segment) get no redirect, because the decoded path goes into `Location` and could point off-site. Caddy serves all entry documents with `Cache-Control: no-cache`. Hashed `/assets/*` retain immutable caching. The unhashed public files `/og-image.png`, `/favicon.svg`, `/favicon-32.png`, `/apple-touch-icon.png`, `/robots.txt` and `/sitemap.xml` get `Cache-Control: public, max-age=86400, must-revalidate` (one day, then revalidate via ETag). `robots.txt` (static in `public/`) allows every crawler and names the sitemap. The build writes `sitemap.xml` (`build/seo-files.ts`, #2129) from `LANGUAGE_ALTERNATES` and `LEGAL_PAGES`, the same lists as the page heads: the root, every language page and the four legal pages, each with its hreflang alternates and x-default. A new language or legal page needs no sitemap edit; `tests/unit/seo/head-meta.test.ts` compares the sitemap with the built pages' canonicals and alternates. Caddyfile changes need a `web` rebuild. Unknown server paths return 404 with the static `404.html` (from `public/`, generated by `scripts/gen-not-found.mjs`, served by the web container's `handle_errors` block). It exists in German and English only and follows the `/de/` or `/en/` prefix, else the browser language, so a visitor under `/es/…` sees German or English, never an empty page. `/api/*` responses come unchanged from the API. Screen routes live in the fragment; an unknown one (`#/foo`) shows the in-game 404 screen (`m-notfound`).

Home screen app (#3209): `/manifest.webmanifest` and `/sw.js` answer with `no-cache`, the manifest as `application/manifest+json`; the icons live one day like the other fixed names. The service worker has no fetch handler and no cache, so it never serves a game file. The Content-Security-Policy needs no extra entry: `default-src 'self'` and `script-src 'self'` cover the manifest and the worker.

Imprint and privacy (#1378) are static pages too: `/impressum/` and `/datenschutz/` (German, the binding text), `/imprint/` and `/privacy/` (English translation, with a line that the German text governs). `scripts/gen-legal.mjs` (`pnpm gen:legal`, checked by `pnpm check`) writes them into `public/` from the text modules `src/i18n/legal/de.ts` and `en.ts`, with `src/styles/legal.css` inlined and no script, so they open without JavaScript under the CSP above. Each page names its translation and the English page as x-default in `hreflang` links (`legalAlternates`). Caddy redirects the paths without the trailing slash and serves them with `Cache-Control: no-cache` (`@legal`). Onboarding (every step, before a profile exists), Settings › About and the account tab link to them: German to the German pages, every other language to the English ones. Open points of the draft are marked `[PRÜFEN: …]`; `tests/unit/ui/legal/open-points.test.ts` fails while one is left.

Run the production configuration smoke locally (use a port allocated to your worker). `pnpm test:deploy:build` builds into its own folder and runs it; the gate runs it as step `deploy` (`pnpm test:suites` includes it) for changes under `deploy/` and `tests/deploy/`, the language registry, the build's language entries and SEO files, and the player-facing paths of the `ui` rule (`src/i18n` and the other client folders, `index.html`, `public/`, `tests/visual/`, `tests/accounts/`; path rules in `scripts/gate-lib.mjs`):

```sh
PORT=20200 pnpm test:deploy:build
# or, with an existing build in dist/:
pnpm build && PORT=20200 pnpm test:deploy
```

`pnpm test:deploy` also runs `tests/deploy/edge-redirects.mjs`: it validates the edge snippet with `caddy validate` inside a stand-in for the shared host Caddyfile (free ports, Caddy's local CA, temp storage), starts it and checks that `www.wobble-beach.gg` answers one `301` to `https://wobble-beach.gg{uri}` on HTTP and HTTPS, and that the retired `wobble-beach.fun` names get no such redirect. It also runs `tests/deploy/caddyfile-mutation.mjs`: it removes the last registry language from the `@index`, then from the `@preview` path list of a Caddyfile copy, and expects the smoke to fail each time. The checkout path may hold a space (`root * "{$WEB_ROOT:/srv}"`). Languages come from `packages/shared/src/languages.ts`, so a new public language needs no test edit. The preview upstream takes any free port (no `SIGNAL_PORT` needed). The smoke runs an isolated native Caddy, or a disposable `caddy:2-alpine` container, against the actual `deploy/Caddyfile` and `dist/`, checks redirects, localized HTML in a JavaScript-disabled browser, asset status/MIME, caching and language-aware crawler rewrites, and removes its container/process on exit. Its preview upstream is only a routing probe; `pnpm -F @wobble/server test test/preview.test.ts` checks the API's real preview HTML and path validation. `LANGUAGE_DIST=dist-cloud` selects the cloud build. Optional `WEB_ROOT` and `API_UPSTREAM` Caddy environment variables support this local smoke; production defaults remain `/srv` and `api:3000`.

## Push keys

Messages to a closed game (Web Push) need one VAPID key pair in `deploy/.env`: `PUSH_VAPID_PUBLIC_KEY` and `PUSH_VAPID_PRIVATE_KEY`. Without them the feature is off and the game says so. One key alone, or two that do not belong together, stops the API at the start.

Make the pair once, on the server, in the `deploy` directory. The command writes both lines into `.env` and prints only the public key, so the private key reaches no terminal and no log. It refuses to replace a pair.

```
docker compose run --rm --no-deps --user "$(id -u):$(id -g)" -v "$PWD/.env:/tmp/push.env" api node dist/push-keys.mjs /tmp/push.env
docker compose up -d api
```

Keep the pair: the browsers tie each subscription to the public key, so a new pair ends all of them. The server sends messages to the push services of Google, Mozilla, Apple and Microsoft only; the API container needs outgoing HTTPS to them.

## Cloudflare relay (#3004)

`TURN_PROVIDER` in `deploy/.env` selects the server that finds direct connections (STUN) and relays the other matches (TURN). `cloudflare` is Cloudflare; `own` or empty is our coturn ([TURN relay](#turn-relay)). Any other value stops the API at the start. Coturn must keep running with its settings (`TURN_URLS`, `TURN_SECRET`) in place while Cloudflare is in use: it [takes over](#our-own-relay-takes-over) when Cloudflare's relay is not available, and it is the way back.

Every online player contacts Cloudflare at the start of a match. The privacy pages must name Cloudflare on the live site before you switch.

### Set up and switch

1. In the Cloudflare dashboard, open **Realtime > TURN Server** and create a TURN app. Set a budget alert for the account under **Manage Account > Billing**: Cloudflare has no spending limit, and the alert is the second line behind the [monthly stop](#free-traffic).
2. Enter both values in `deploy/.env` (mode 600). They have no effect yet. They never go into the repository, a ticket, a log or a `VITE_` variable.
   - `CLOUDFLARE_TURN_KEY_ID`: the ID of the key.
   - `CLOUDFLARE_TURN_KEY_SECRET`: its secret.
3. Set `TURN_PROVIDER=cloudflare`, leave `STUN_URLS` empty, and recreate the API:

   ```sh
   docker compose -f deploy/docker-compose.yml up -d --no-deps --force-recreate api
   curl -s https://wobble-beach.gg/api/healthz   # "relay":"ok"
   ```

4. Play a match between two networks. The browser console names the path (`candidate pair: srflx`, `prflx` or `relay`). To test the relay over 443, block UDP on one device and play again; the pair must be `relay`.

The API recreation closes the signalling sockets; clients connect again on their own, and running matches go on.

**Way back:** set `TURN_PROVIDER=own` and recreate the API with the same command. New matches use coturn from then on. No client or server release is needed.

**Change the key:** create a second TURN app, enter its two values, recreate the API and check `"relay":"ok"`. Delete the old app after six hours; a match still running on it loses its relay when you delete it earlier.

### What players get

The API asks Cloudflare for access and sends the player the username, the credential and two addresses:

- `turn:turn.cloudflare.com:3478?transport=udp`, the fast path.
- `turns:turn.cloudflare.com:443?transport=tcp`, for networks that block UDP.

Cloudflare offers more addresses. The browser asks every one of them before a match, so the API names one per case. The STUN address is `stun:stun.cloudflare.com:3478`; `STUN_URLS` replaces it.

Four accesses are ready while anyone is in a room, so a match does not wait for Cloudflare. If none is left, a request waits at most 500 ms, then the match connects without a relay. An access lives six hours and is reused until three hours are left, because Cloudflare cuts a connection when its access runs out and the longest match takes three hours. The API ends an access at Cloudflare five minutes after its last match.

Limits with Cloudflare (`packages/server/src/config.ts`):

| Limit | Value |
| --- | --- |
| `TURN_REQUESTS_PER_ADDRESS` | 240 requests per address per hour |
| `TURN_ADDRESSES_TOTAL` / `TURN_ADDRESSES_PER_NETWORK` | 100 addresses with access / 20 per IPv6 /56 network |
| `TURN_SEATS_PER_ADDRESS` / `TURN_SEATS_PER_NETWORK` | 20 players with access at the same time per address / 28 per IPv6 /56 network |
| `TURN_SEATS_TOTAL` | 200 players with access at the same time |
| `RELAY_BUDGET_BYTES` | 350 GB per calendar month, see [Free traffic](#free-traffic) |

An address is one IPv4 address or one IPv6 /64. The limits of our own relay are under [Relay limits in force and capacity](#relay-limits-in-force-and-capacity). Cloudflare receives the lifetime of an access and nothing about the player who gets it.

### State and failures

`relay` in `/healthz` exists only with `TURN_PROVIDER=cloudflare`. The status code stays 200, because direct matches go on in every state.

| `relay` | Meaning | Log line |
| --- | --- | --- |
| `starting` | no first answer from Cloudflare yet, or the stored traffic of the month is not read; coturn serves until then | `{"event":"relay-budget","state":"not-stored"}` if the database refused |
| `ok` | access is available | `{"event":"relay-access","state":"ok"}` after a failure |
| `fallback` | our own relay has [taken over](#our-own-relay-takes-over) | `{"event":"relay-provider","relay":"own"}` |
| `failing` | Cloudflare gives no access, and coturn is not set up | `{"event":"relay-access","state":"failing","reason":"…"}` |
| `used-up` | the monthly stop is reached, see below, and coturn is not set up | `{"event":"relay-budget","state":"used-up","estimateGb":…}` |

Reasons: `no-key` (a value is missing), `http-403` and other status codes (Cloudflare refused; check the key), `answer` (unexpected content), `timeout` (over 3 s), `network`. The API tries again every 30 seconds. The line `{"event":"relay-access","state":"not-ended"}` says that Cloudflare refused several times to end an access; the API keeps trying.

### Our own relay takes over

With `TURN_PROVIDER=cloudflare` and coturn set up, new relay access comes from coturn:

- from the [monthly stop](#free-traffic) until the next month (UTC) begins, also after a restart of the API;
- while Cloudflare gives no access, or has none ready for a request. The API asks Cloudflare again every 30 seconds and goes back when it answers;
- after a start, until the sum of the month is read.

Running matches keep the access they have. Players see no message; "Relay full" appears only when coturn is full too. The two players of a match may use different relays. Access from coturn has coturn's [limits](#relay-limits-in-force-and-capacity) and does not count for the month. STUN stays at Cloudflare.

`/healthz` says `"relay":"fallback"` while coturn has taken over. The log says `{"event":"relay-provider","relay":"own"}`, and `"relay":"cloudflare"` when it goes back; the line before it gives the reason (`used-up` or `failing`). Without `TURN_URLS` and `TURN_SECRET` nothing takes over, and `/healthz` says `failing` or `used-up`.

### Free traffic

Cloudflare sends 1,000 GB a month free of charge and then takes $0.05 per GB, with no upper limit. STUN is free. Only the traffic from Cloudflare to the players counts. The API gives no more relay access when the sum of a calendar month (UTC) reaches 350 GB. This stop is an estimate of our server; the budget alert at Cloudflare is the second line. When the alert comes, read the real number (below) and set `TURN_PROVIDER=own` if needed.

```text
estimate = time of all seats with relay access x 25 kB/s
         + time these accesses can still last x 25 kB/s for each seat
```

A player receives 15.7 kB/s at the peak ([measurement](#turn-relay)); 25 kB/s adds the relay's headers and a margin. The second part is a reserve: at most 540 MB per seat when an access is handed out. It goes back when the access ends. After a restart of the API, the reserve stored before stays in the sum until the month ends.

350 GB leaves room because Cloudflare's billing month may start on any day and then holds parts of two calendar months, and because matches that run at the stop go on. For each month that is 350 GB plus at most 108 GB (200 seats x 6 hours x 25 kB/s): 2 x 458 GB = 916 GB.

The table `relay_month` keeps one row a month: `month`, `estimated_bytes` (the sum above, with the reserve) and `limit_bytes`. Relay access is stopped while `estimated_bytes >= limit_bytes` in the row of the current month. The API writes it every minute, within about 10 seconds after new access, and when it stops. Because the reserve is stored, matches that run through a restart stay counted. A failed write is logged once as `not-stored` and goes into the next one. After a start the API gives no relay access until it has read the sum. Admins see the sum, the limit and the relay in use in the game: Admin, tab **Connections**.

At the stop, coturn takes over until the next month begins. Without coturn, players see "Relay full" and direct matches go on. The sum stays at the limit until then, also when running matches end.

To read the real number at Cloudflare, use this query; its [analytics](https://developers.cloudflare.com/realtime/turn/analytics/) are up to date within about 30 seconds. Use an API token with the permission "Account Analytics", which you keep off the server:

```sh
curl -s https://api.cloudflare.com/client/v4/graphql -H "Authorization: Bearer $CF_ANALYTICS" -H 'Content-Type: application/json' \
  -d '{"query":"query($a:string!,$from:Date!,$to:Date!){viewer{accounts(filter:{accountTag:$a}){callsTurnUsageAdaptiveGroups(filter:{date_geq:$from,date_leq:$to},limit:1){sum{egressBytes}}}}}","variables":{"a":"<account ID>","from":"2027-01-01","to":"2027-01-31"}}'
```

## TURN relay

This section is about our own relay, in use with `TURN_PROVIDER=own` or empty. The optional coturn service on Eve adds to the direct ICE paths. Host and srflx candidates keep their normal priority; TURN is the fallback when mDNS or NAT hairpinning blocks the direct path. Signaling and game protocol stay the same. The maintainer runs the steps below on Eve after the merge.

1. In `deploy/.env`, set `TURN_EXTERNAL_IP` to Eve's public IPv4. Create a private shared secret and write it straight into the file without printing it:

   ```sh
   umask 077
   printf '\nTURN_SECRET=%s\n' "$(openssl rand -hex 32)" >> deploy/.env
   chmod 600 deploy/.env
   ```

   Remove any existing `TURN_SECRET` entry first. The API does not start if `TURN_SECRET` is set but shorter than 32 hex characters or not hex (`openssl rand -hex 32` meets this). API and coturn read the same secret from this file; it never goes into the repository, `VITE_` variables or a client build. Never pass on `docker compose config` without `--quiet` or `--services`: the expanded config contains secrets.

2. Open **3478/UDP**, **3478/TCP** and **49160–49999/UDP** (840 ports) in the firewall first, then run `up -d --force-recreate coturn`. coturn runs in the host network (`network_mode: host`) and binds these ports directly on the public IPv4 in `TURN_EXTERNAL_IP`; Docker publishes no ports. So a second relay user's peer address on the same server stays public, outside the blocked private ranges. It also lets a relay peer reach other UDP services on Eve's public IPv4; none but coturn listens there, and it must stay that way (check `ss -lun` on Eve). `--denied-peer-ip=$TURN_EXTERNAL_IP` is no fix: on a local coturn 4.18 instance it also blocks data between two allocations of the same server (`error 403` on `CreatePermission`), which is normal relaying (#708). Caddy still handles only HTTP/WebSocket on 80/443; the snippet `deploy/caddy/wobble-beach.fun.caddy` already forwards `/api/*` (signalling included) to the API, so no extra Caddy route or TURN proxy is needed. TURN over TLS/443 is not set up.

3. Start the relay and check the configuration:

   ```sh
   docker compose -f deploy/docker-compose.yml --profile turn config --quiet
   docker compose -f deploy/docker-compose.yml --profile turn up -d coturn
   ```

   The secret is not on the coturn command line (`ps`, `docker inspect` Config.Cmd): the entrypoint reads `TURN_SECRET` from `deploy/.env`, writes `static-auth-secret=…` to `/run/coturn/secret.conf` (tmpfs, umask 077) and starts `turnserver -c /run/coturn/secret.conf` (no `-n`, which ignores every config file; coturn 4.18 has no `--config-file`). After a secret change, recreate `api` and `coturn` (`up -d --force-recreate`) and check that `Config.Cmd` shows no secret. After a change to the coturn command, test it first with [Check coturn start locally](#check-coturn-start-locally), recreate the container on purpose (`up -d --force-recreate coturn`) and repeat step 5.

   Without `TURN_SECRET` or `TURN_EXTERNAL_IP` the service does not start. It allows UDP relay endpoints also for clients on TCP/3478. Private, local and multicast peer addresses are blocked, so the public relay opens no access to the internal network, and so are the reserved IPv4 ranges 192.0.0.0/24, 198.18.0.0/15 and 240.0.0.0/4 (#1867). Never add `--denied-peer-ip=::`: coturn 4.18 then blocks every IPv4 peer (#437). Each quota identity (the stable username suffix) may hold 2 allocations (for example UDP and TCP TURN of one browser), 200 in total (limits: [Relay limits in force and capacity](#relay-limits-in-force-and-capacity)), far below the 840 ports of 49160 to 49999 (one per allocation), so the pool does not run dry; the API limit of 2000 signaling sockets and today's use (few players) lie far below too. Signaling issues credentials only for both occupied seats, after at least ten seconds of pairing or after the first server-relayed signal (`ready`, offer or answer) of the P2P handshake; a bare `turn` request is no proof. The client asks once at pairing, after an inert `ready` that counts as proof and before the first offer; otherwise the ten-second minimum applies. In event rooms, an event that has not started allows this first handshake only until `EVENT_ADMISSION_GRACE_MS` (45 seconds after the event end); running event matches keep their reconnect path.

   The credential ledger caps addresses with a valid username at **100 in total** (`TURN_ADDRESSES_TOTAL`) and at **20 per IPv6 /56 network** (`TURN_ADDRESSES_PER_NETWORK`, #2909; an address is one IPv4 address or one IPv6 /64); a separate request ledger serves at most **240 credential requests per address per rolling hour** (`TURN_REQUESTS_PER_ADDRESS`, `TURN_ADDRESS_WINDOW_MS`, #2889). That is 8 requests per player and match for two players behind one address who play 15 matches of four minutes: one at the pairing, the rest for reconnects and reloads of either side. An address reuses its live username while at least half the TTL remains, also for a reloaded page or another player behind it, so it gets at most 25 new usernames per hour. This replaces the limit of four new usernames per hour (#1014), which normal play reached. Fewer than **100 addresses** cannot fill the 200 relay allocations, however often they renew. The username has the form `expiry:HMAC-address`; the HMAC-SHA256 suffix holds no plaintext address and stays stable for the same address and server secret across renewals and API restarts. For `--user-quota=2` coturn 4.18 strips the expiry, so old, still renewed allocations of one address also count toward the two. Players behind one shared NAT address share these two allocations, the live username and the 240 requests per hour; after that, connections stay STUN-only.

   Room expiry, leaving and recreating do not reset the hourly budget. Credentials expire after **300 seconds** (`TURN_TTL_SECONDS`): a seat left early gets no new credentials, and its issued REST username allows no new allocation after five minutes at most. A coturn refresh on an open allocation uses the stored key, so the short username expiry does not end running relay matches. `turnUser` can reuse a known credential of the same address while at least half the TTL remains; the hint does not replace live membership.

   Each quota refusal writes a counter to the server log, without address or credential; `relay` says which relay refused (`own` or `cloudflare`, each with its own counter), and for `address` the field `limit` says `requests` or `network`. An empty pool answers `turn` with `turnUnavailable: 'global'`, the address budget and the network limit with `address`; the client then shows a notice for that reason ("Relay full" only for `global`) and tries STUN. On a browser TURN ICE event with code 486 (allocation quota) it shows the `address` notice and drops the cached credential; the direct STUN candidates stay active. An API restart empties both ledgers; issued REST credentials stay valid at coturn until they expire.

   **Real relay occupancy (#1066).** coturn renews allocations past credential expiry, so the ledger underestimates occupancy. coturn therefore starts with `--prometheus` (port 9641, metric `turn_total_allocations`), and the API container reads it through `TURN_METRICS_URL=http://host.docker.internal:9641/metrics` (every 5 s). From `--total-quota` (200, `TURN_RELAY_ALLOCATIONS_MAX`) on, the API issues no credentials to new addresses (`turnUnavailable: 'global'`, the client's relay-full path); valid credentials are still reused. If the metric is empty, unreachable or older than 20 s, the ledger alone decides; it also decides when coturn emits no `turn_total_allocations` at all (no active allocation), which is expected. The address limit (#1014) is unchanged. coturn binds the metric with `--prometheus-address=${TURN_METRICS_ADDRESS:-172.17.0.1}` (supported by the pinned image 4.18.0-r0, checked with `turnserver --help`) only to the Docker bridge gateway, not to all interfaces, so only containers reach it, through `host.docker.internal`; if Eve's bridge gateway differs (`docker network inspect bridge`), set `TURN_METRICS_ADDRESS`. Check after the deploy: on Eve `curl -s http://172.17.0.1:9641/metrics | grep turn_total_allocations`; from another machine `nc -zv <Eve-IP> 9641` must fail; in operation the API log shows no steady `turn-refused` with `reason: global`.

   **Host firewall.** On Eve, ufw (`INPUT` policy `DROP`) also blocks traffic from the Compose network to the bridge gateway; without a rule the API container times out on the metric and silently falls back to the ledger. `docker network inspect wobble-beach_default -f '{{range .IPAM.Config}}{{.Subnet}}{{end}}'` shows the Compose subnet (on Eve `172.20.0.0/16`). Rule, only for this port and target:

   ```sh
   sudo ufw allow from 172.20.0.0/16 to 172.17.0.1 port 9641 proto tcp comment "wobble api to coturn metrics"
   ```

   Check from the API container, not only from the host: `docker exec wobble-beach-api-1 node -e "fetch('http://host.docker.internal:9641/metrics',{signal:AbortSignal.timeout(4000)}).then(r=>console.log(r.status)).catch(e=>console.log(e.name))"` must print `200`. If the subnet changes (network recreated), adjust the rule.

   **Credential budget and real occupancy stay separate:** the API's address ledger (limits: [Relay limits in force and capacity](#relay-limits-in-force-and-capacity)) does not count allocations renewed after credential expiry. With at least 100 addresses already on the relay, the API can issue new credentials before the browser sees the real quota, and browsers do not report code 486 reliably everywhere. Exact detection before issuing needs more coturn telemetry (follow-up issue). No automatic relay restarts, no permanent capacity reservations.

   The port range lies in the Linux default ephemeral range (32768 to 60999); with `network_mode: host` another process can hold a port there, coturn skips it, and the usable count drops slightly (host sysctl unchanged).

   `--max-bps=80000` means **80000 bytes/s per direction** (640 kbit/s), not 80 kbit/s, per allocation (coturn session), with in and out counted separately (`turnserver --help`, 4.18). `--bps-capacity=16000000` (all sessions together, 16 MB/s or 128 Mbit/s) keeps the ceiling from before the extension (80 × 200000); without it, 840 allocations at 200000 bytes/s per session could draw over 160 MB/s. coturn 4.18 reserves `--max-bps` per allocation from the capacity, regardless of real traffic (with `--max-bps=200000` the local test refused everything from the 81st allocation on with `error 486`), so `--total-quota` ≤ capacity ÷ `--max-bps` (16000000 ÷ 80000 = 200). Measured locally on 2026-11-11 (Chromium, two contexts, direct connection, transport `getStats()` in 1 s windows, plus a 4-byte ChannelData header per packet): a running online match sends and receives a steady 15.3 kB/s per direction (peak 15.7 kB/s, about 99 packets/s); a reconnect showed no higher peak. With 36 bytes per packet (Send/Data indication) it would be 19.3 kB/s. `--max-bps=80000` is more than four times the peak. The measurement did not go through a real TURN relay; after the deploy, check with a relay match that nothing is throttled. See [coturn options](https://github.com/coturn/coturn/blob/master/README.turnserver).

4. Advertise the relay in `deploy/.env`:

   ```dotenv
   TURN_URLS=turn:wobble-beach.gg:3478?transport=udp,turn:wobble-beach.gg:3478?transport=tcp
   ```

   Then recreate `api` with `docker compose -f deploy/docker-compose.yml up -d --build --no-deps api` and update the client as above. `joined` and `peer-joined` report the pairing without credentials; the `turn` answer at handshake start gives each seat a TURN configuration: a time-limited username with a stable, key-bound address suffix and a derived HMAC-SHA1 password, valid for **300 seconds** and reused while at least 150 seconds remain. A `turnUser` hint only reuses a known, still long-valid username of the same address; it does not replace room membership. With the budget used up, the `ice` field is missing and the client uses STUN (`turnUnavailable: 'global'` = empty global credential pool). From the deploy on, old open tabs get only STUN for new attempts; running relay connections stay. No transition phase for `/ice`.

   On a reconnect over an existing member socket the client keeps its credential; below **150 seconds** remaining it asks with `turn` and waits at most **2000 ms** within its remaining connect window, buffering signals, then continues with STUN if no answer comes. A new socket requests its credential with `turn` at handshake start after retaking the reserved seat. The existing **15000 ms** connect window (quick match: from the pairing) stays.

5. **From a machine outside Eve**, pair two test clients over signaling in a shared room and use the short-lived `username`/`credential` from its `joined` or `peer-joined` message for a reach test with coturn installed:

   ```sh
   turnutils_uclient -v -c -m 1 -n 10 -e '<own-public-IPv4>' -r 3480 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   # Also check the client-to-TURN TCP path, with fresh credentials:
   turnutils_uclient -v -c -m 1 -n 10 -t -e '<own-public-IPv4>' -r 3480 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   # Permission for a public peer (your own public IPv4), again with fresh credentials:
   turnutils_uclient -v -c -m 1 -n 3 -e '<own-public-IPv4>' -r 3480 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   ```

   (`<own-public-IPv4>` is your own public IPv4.) Keep `-c -m 1` and use a free allocation slot under a signaling credential for each run (all usernames of one address share the same two slots; repeated pairing does not bypass the limit): a username holds at most 2 allocations, and one `turnutils_uclient` run uses both (RTP and RTCP), so a second run with the same data ends with `error 486`. Without `-e` or `-y` the program does nothing, and `-y` (client to client) uses four allocations and ends with `error 486`, so use `-e`. Allocations, `channel bind` and the data exchange between the test clients must succeed; `error 403` on `channel bind` shows a blocked peer address. A `docker compose exec coturn ...` on Eve alone does not test the external firewall. Then repeat the failed quick match on the affected LAN: a game start before the deadline and `[net] connected (quick), candidate pair: relay` confirm the fallback; a working direct network still shows `host` or `srflx`. After a TTL change, also run a relay session longer than the TTL and check the allocation refresh. The maintainer runs these live checks after the deploy; the local merge gate does not cover them.

On failure, the fifth console line names the offered STUN/TURN entries, the source (`signal` or `fallback`; older reports also `api`) and the gathered relay candidates per side: `turn x1` with `local 0` means offered, but no relay candidate gathered locally; `turn unavailable` means STUN-only. The anonymous `/connect-failures` report holds a compact form of at most 64 characters, without URLs or credentials. The route accepts at most two reports per minute per client address (IPv6 per /64) and ten in total; refused repeats from one address use no further global budget, and the address counters live only in memory.

**TURN quota decision (#1868, address limit changed in #2889):** the relay totals ([Relay limits in force and capacity](#relay-limits-in-force-and-capacity)) stay. So the [decision made in #1014](https://github.com/l4ci/wobble-beach/issues/1014#issuecomment-6864250488) stands: credentials only for paired room seats, refusals counted and logged. Exhaustion through many addresses stays an accepted residual risk. Stricter address quotas would also hit players behind shared NAT; binding to an account or device would be a new product decision.

Rollback: empty `TURN_SECRET` and `TURN_URLS` in `deploy/.env`, recreate `api` and run `docker compose -f deploy/docker-compose.yml --profile turn stop coturn`. `sudo ufw delete allow from 172.20.0.0/16 to 172.17.0.1 port 9641 proto tcp` removes the metric rule; then empty `TURN_METRICS_URL`. Signaling then issues no TURN credentials and names no STUN server, so only players in one network still connect directly. To keep direct connections across networks, set `STUN_URLS` before you stop coturn ([STUN for direct connections](#stun-for-direct-connections-2935)). When you rotate the shared secret, let running relay matches finish: their old credentials cannot renew an allocation afterwards.

### STUN for direct connections (#2935)

Before a direct connection a browser asks a STUN server for its own public address. That server is our coturn, on 3478/UDP. The API names it to every client in the first message of a signalling socket (`stun`), so the client contains no address. The API takes host and port from `TURN_URLS`; `STUN_URLS` (1 to 4 addresses, comma-separated, each `stun:host` or `stun:host:port`) replaces them; the API does not start with an address it cannot read. Without `TURN_SECRET`, `TURN_URLS` and `STUN_URLS` it names none, and only players in one network connect directly.

STUN needs no login and takes no allocation, so it works when the relay is full or refuses a login. 

What is lost against the public server used before:

- When coturn is down, players in different networks do not connect: STUN and the relay are the same process. They see the usual connection error after 15 seconds. Players in one network still connect.
- coturn listens on the public IPv4 only (`TURN_EXTERNAL_IP`). Two players who could connect to each other only over IPv6 need the relay.

The compose healthcheck of coturn asks it one STUN question every 30 seconds with `turnutils_stunclient` from the image. `docker compose ps` shows the result; Docker does not restart an unhealthy container by itself. The check starts when coturn is next recreated.

With the options in `deploy/docker-compose.yml`, coturn 4.18 answers a 20-byte request with 40 bytes. `tests/unit/deploy/stun-wiring.test.ts` keeps the options that set this. `stun_binding_request` on the metrics port counts the requests.

Order of the deploy:

1. Check that coturn runs and that `TURN_SECRET` and `TURN_URLS` are set in `deploy/.env`. The coturn options, its limits and the firewall do not change (3478/UDP is already open), so do not recreate coturn: running relay matches stay up.
2. From a machine outside Eve, run the check below. Go on only if it prints an address.
3. Run `deploy/deploy.sh`. It recreates `api` before `web`, so a new client always finds a server that names the address. Older clients ignore the message and keep the server they know until their page reloads.

Check, from a machine outside Eve, before and after the deploy:

```sh
docker run --rm --entrypoint turnutils_stunclient coturn/coturn:4.18.0-r0 -p 3478 wobble-beach.gg   # prints "UDP reflexive addr: <your public IPv4>:<port>"
```

After the deploy, also open an online room in a browser and look at the first message of the `/api/signal` WebSocket: `{"t":"stun","urls":["stun:wobble-beach.gg:3478"]}`. A match between two networks logs `candidate pair: srflx` or `prflx`.

To switch back without a new game version, set `STUN_URLS` in `deploy/.env` to another STUN server and recreate `api` (`docker compose -f deploy/docker-compose.yml up -d --no-deps --force-recreate api`). Clients use it from their next signalling socket. A server of another company must be named on the privacy pages first. To undo it, empty `STUN_URLS` and recreate `api`. `deploy/deploy.sh rollback` returns to the previous client and server as usual. The previous server names no address: a page that still runs the new client keeps the one it heard before, and a page that heard none has no STUN server until it is loaded again.

### Relay limits in force and capacity

These limits are the single reference; the TURN steps above point here.

| Limit | Value | Source |
| --- | --- | --- |
| `TURN_ADDRESSES_TOTAL` | 100 addresses with a valid username | `packages/server/src/config.ts` |
| `TURN_REQUESTS_PER_ADDRESS` | 240 credential requests per address per hour (at most 25 new usernames) | `packages/server/src/config.ts` |
| `TURN_RELAY_ALLOCATIONS_MAX` / `--total-quota` | 200 allocations | `config.ts`, `deploy/docker-compose.yml` |
| `--user-quota` | 2 allocations per address identity | `deploy/docker-compose.yml` |
| `--max-bps` / `--bps-capacity` | 80000 B/s per direction and allocation / 16000000 B/s in total | `deploy/docker-compose.yml` |
| coturn container | 256 MB RAM, 128 processes; 840 relay ports | `deploy/docker-compose.yml` |
| Host (Eve) | Hetzner CX23, 2 vCPU, 3.8 GB RAM, no swap; 20 TB traffic per month included | maintainer, ticket #1079 |

`--total-quota` (200 allocations, 100 matches) is far above what Eve's CPU carries. One relayed match (2 allocations) uses about 0.065 cores of coturn CPU and about 73 kB/s in plus out; the host holds about 20 concurrent relay matches before it passes 70 percent CPU. The limits do not protect the host: it would overload first, together with the other projects on Eve. This is a linear estimate from one measured match.

Once `turn_total_allocations` is regularly above 30 (about 15 concurrent relay matches) or host CPU in relay peaks is above 50 percent, move to a larger server type with at least 4 vCPU before you raise `--total-quota` (plan about 0.65 cores per 10 matches). Check every raise with a measurement run from several addresses. Changing the values means adjusting `packages/server/test/turn-credentials.test.ts` (it asserts `TURN_ADDRESSES_TOTAL >= 100`); `--total-quota` and `TURN_RELAY_ALLOCATIONS_MAX` must stay equal (`turn-occupancy.test.ts`); deploy coturn and API together.

### Check coturn start locally

The full path from room pairing to the DataChannel has the [isolated local TURN browser proof](../tests/turn-local/README.md): it reuses the Compose command with authentication, block lists and quotas (only the test ports lie in the assigned local port block), and both browsers must select a `relay` path and transfer ping/pong.

The sequence below checks the coturn service from the checked-in Compose file on a local Docker with a throwaway secret, touching neither Eve nor `deploy/.env`. Bash, repository root. coturn uses the host network: on macOS (OrbStack, Docker Desktop) that is inside the VM, on Linux the machine itself. The test IPv4 must exist there and lie outside the blocked ranges (`203.0.113.76` is a documentation range).

```sh
T=$(mktemp -d); umask 077
IP=203.0.113.76; SECRET=$(openssl rand -hex 32)
printf 'TURN_SECRET=%s\nTURN_EXTERNAL_IP=%s\nPOSTGRES_PASSWORD=x\n' "$SECRET" "$IP" > "$T/env"
docker run --rm --net=host --cap-add NET_ADMIN alpine ip addr add "$IP/32" dev lo   # Linux: ip addr add "$IP/32" dev lo
c() { docker compose -p coturncheck --env-file "$T/env" -f deploy/docker-compose.yml --profile turn "$@"; }
mint() { U="$(( $(date +%s) + 3600 )):$(openssl rand -hex 16)"; P=$(printf %s "$U" | openssl dgst -sha1 -hmac "$1" -binary | base64); }
uc() { docker exec coturncheck-coturn-1 turnutils_uclient -v -c -m 1 -n 1 -p 3478 -u "$U" -w "$P" "$@" "$IP" 2>&1; }

c config -q && c up -d coturn && sleep 4
# 1. The container runs and does not restart: running restarts=0
docker inspect coturncheck-coturn-1 --format '{{.State.Status}} restarts={{.RestartCount}}'
# 2. Valid credential (like the signaling issuer in packages/server/src/turn-credentials.ts): two "Received relay addr" (one run uses RTP and RTCP), no "error"
mint "$SECRET"; uc -e 198.51.100.5 | grep -E 'Received relay|error'
# 3. Credential with a wrong secret: "Cannot complete Allocation", "are wrong" in the log (count above 0)
mint "$(openssl rand -hex 32)"; uc -e 198.51.100.5 | grep -E 'Received relay|Cannot complete'
docker logs coturncheck-coturn-1 2>&1 | grep -c 'are wrong'
# 4. The secret is not in Cmd, Entrypoint, Args or Path (0 each); Config.Env holds TURN_SECRET on purpose
for k in Config.Cmd Config.Entrypoint Args Path; do docker inspect coturncheck-coturn-1 --format "{{json .$k}}" | grep -c "$SECRET"; done
# 6. Blocked peer: "channel bind: error 403"
mint "$SECRET"; uc -e 10.0.0.1 | grep 'channel bind'
# 7. Quota: same username, second run: "error 486" (one run already holds 2 allocations)
mint "$SECRET"; uc -e 198.51.100.5 | grep -c 'Received relay'; uc -e 198.51.100.5 | grep -c 'error 486'
# 5. Fail closed: empty secret or empty IP: ExitCode 1, "turnserver-gestartet=0" (turnserver started = 0)
for v in TURN_SECRET TURN_EXTERNAL_IP; do
  ( export "$v="; c up -d --force-recreate coturn >/dev/null ); sleep 4
  docker inspect coturncheck-coturn-1 --format "$v leer: {{.State.Status}} exit={{.State.ExitCode}}"
  echo "turnserver-gestartet=$(docker logs coturncheck-coturn-1 2>&1 | grep -c 'Coturn Version')"
done

c down -v; docker run --rm --net=host --cap-add NET_ADMIN alpine ip addr del "$IP/32" dev lo; rm -rf "$T"
```

`--user-quota=2` is smaller than the total of 200 so one username cannot drain the port pool (#708). As in step 5, a `-m 1` run uses both allocations and any further one with the same credential, also from earlier runs, ends with `error 486`: that is the quota, so create a new credential with `mint` for each run. `turnutils_uclient` needs `-e <Peer-IPv4>` or `-y` (four allocations, does not fit the quota), otherwise it runs through without output. A `turnserver` started by hand in the read-only container must log to `stdout` or under `/run/coturn` (`--log-file=stdout`); the default path is not writable. `Config.Env` holds `TURN_SECRET` because Compose passes it through `environment:`; only the command line (`ps`, `Config.Cmd`) is free of it.

## Health route, request log and monitoring

`GET /healthz` (public: `https://wobble-beach.gg/api/healthz`) answers `200` only if `SELECT 1` against the database succeeds, otherwise `503`. The body holds only status, no identifiers: `{"status":"ok","database":true,"cloud":true,"version":"x.y.z"}` (`version` is the image's release version, see [Image labels](#image-labels); if it is missing, the field is missing). Only with `ECONOMY_LIVE=1` does the body also hold `"economy":"live"` or `"closed"` (#1530), and only with `TURN_PROVIDER=cloudflare` the [state of the relay](#state-and-failures) as `relay`. `cloud:false` means: cloud and accounts are locked after a deletion journal error (see `docs/account-operations.md`); the status stays `200`, because signaling keeps running. No rate limit, `Cache-Control: no-store`. The API's Compose healthcheck and `deploy/deploy.sh` use it and read only the status code (`200` = healthy); the web service starts only once the API is healthy (`depends_on` with `condition: service_healthy`).

Request log: the API process writes one JSON line per finished request to stdout: `{"event":"request","id":"req-1","method":"GET","route":"/v4/account/saves/poll","status":200,"ms":4,"session":"3f9a0c1b7e","build":"0123456789ab"}`. `route` is the route pattern, never the URL. `session` (#1655) appears only for a signed-in session: a truncated HMAC of the session with a random per-process key. `build` is the client build ID from the header `X-Wobble-Build`; only exactly 12 hex digits are logged, otherwise the field is missing. Reading it: `docs/account-operations.md`, section on counting requests per session. The log holds no query, headers, cookies, tokens, raw session IDs, body, email addresses or IP addresses. `/healthz` is not logged. Failed database checks write a line to stderr (`health check failed: database …`).

External monitoring: healthchecks.io polls no URL; it is a dead man's switch. The host pings every minute, and the service emails an alert when pings stop or a `/fail` ping arrives. The account belongs to the operator.

`deploy/healthcheck-ping.sh` (only `curl`) runs two independent checks through the edge proxy (this covers Caddy and TLS), each with a 10 s timeout. Each check sends its own ping URL a success ping or the same ping with `/fail` appended:

- Check "API": `GET https://wobble-beach.gg/api/healthz`, healthy on `200` and `"cloud":true` in the body. Variable `HEALTHCHECK_API_PING_URL`.
- Check `Spiel` (the game): `GET https://wobble-beach.gg/`, healthy on `200` and the marker `id="wrap"` in the body (the game container from `index.html`). Variable `HEALTHCHECK_WEB_PING_URL`.

Check "API" also fails for two faults that leave the public status at `200`, so the game stays online (#3155):

- The database takes no writes: the body holds `"dbWrite":false`. The API checks this at start and then once a minute, not per request: one transaction with an `UPDATE` that matches no row, so it leaves nothing behind. A check that is still open after a minute counts as failed. The script prints `database-write FAIL`.
- A disk is nearly full: `df` on the host reports 90 percent or more for `/`. `HEALTHCHECK_DISK_PATHS` (space-separated) and `HEALTHCHECK_DISK_MAX_PERCENT` in `deploy/.env` change paths and limit. Name each file system that holds Docker volumes or backups and is not `/`. An unreadable path or limit counts as a fault. The script prints `disk FAIL <path>`.

The disk check runs only with `HEALTHCHECK_API_PING_URL` set.

An empty variable skips its check; with both empty the script does nothing and exits `0`. The ping uses `curl -m 10 --retry 5` (as the healthchecks.io shell docs do) and passes the URL through stdin, so it is not in the process list. A timer runs both checks every minute.

Setup by the operator:

1. At healthchecks.io, create two checks, "API" and `Spiel`. Each: period 1 minute, grace time 5 minutes, email notification (the address is stored in the service, not in the repository).
2. Put both ping URLs into `deploy/.env`: `HEALTHCHECK_API_PING_URL=…` and `HEALTHCHECK_WEB_PING_URL=…`. The file has mode 600. The URLs are secret and never go into a commit, a ticket or a log.
3. Install and start the units:

```sh
sudo cp /srv/wobble-beach/repo/deploy/wobble-healthcheck.service /srv/wobble-beach/repo/deploy/wobble-healthcheck.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wobble-healthcheck.timer
```

4. Check success: `sudo systemctl start wobble-healthcheck.service` and `systemctl status wobble-healthcheck.service`. A green ping appears in the service.
5. Check the failure case: set `SITE_ORIGIN` to an address that returns `404`, for example `sudo sh -c 'set -a; . /srv/wobble-beach/repo/deploy/.env; set +a; SITE_ORIGIN=https://wobble-beach.gg/x sh /srv/wobble-beach/repo/deploy/healthcheck-ping.sh'`. Both checks report `/fail` and turn red; do not change the host itself for this. The script prints one line per check (`api ok`, `web FAIL`; on a ping error `api ping-error`), never a ping URL: here in the terminal, in the service in the journal (`sudo journalctl -u wobble-healthcheck.service -n 20`). The exit code is `0` even when a check reports `FAIL` (`1` only when a ping itself fails; `echo $?` right after); the healthchecks.io dashboard shows the red result.

Alert types:

- Pings stop (the check turns red after period plus grace time): host, timer or network is down. Check: `systemctl status wobble-healthcheck.timer`, `sudo journalctl -u wobble-healthcheck.service -n 20` (without `sudo`, `journalctl` shows a non-root user no service messages).
- `/fail` on check `Spiel`: the host runs, but `/` does not return `200` with the game page (web container, edge proxy or TLS broken).
- `/fail` on check "API": the host runs, but `/api/healthz` is not healthy: a status other than `200` (database or API down, edge proxy broken) or `"cloud":false` (cloud and accounts locked after a deletion journal error; never recreate the deletion journal, see `docs/account-operations.md`).

### Alarms

| Alarm | Meaning | What to do |
|---|---|---|
| Check "API" or `Spiel`: pings stop | Host, timer or network is down. | `systemctl status wobble-healthcheck.timer`, `sudo journalctl -u wobble-healthcheck.service -n 20`. |
| Check `Spiel`: `/fail` | `/` does not deliver the game page. | Check the web container and `edge-caddy` (commands below). |
| Check "API": `/fail`, journal shows only `api FAIL` | `/api/healthz` is not `200`, or says `"cloud":false`. | Commands below. For a locked cloud, see [Account operations](account-operations.md#separate-deletion-journal-and-restore). Never recreate the deletion journal. |
| Check "API": `/fail`, journal shows `disk FAIL <path>` | That file system is nearly full (or `df` cannot read it). | `df -h <path>`, `docker system df`, `du -xsh` on the backup directory. Remove old images (`docker image prune`) and old manual copies. Never delete the database or deletion volume. |
| Check "API": `/fail`, journal shows `database-write FAIL` | PostgreSQL refuses or does not answer writes. | `df -h` first, then `docker compose -f …/deploy/docker-compose.yml logs --tail=100 db api`. The API log names the code: `25006` read-only, `53100` disk full. The alarm clears by itself within a minute after the repair. |
| Backup check: `/fail` | A backup run failed. | `sudo journalctl -u wobble-backup.service -n 30` names the step. Repair it, then `sudo systemctl start wobble-backup.service`. |
| Backup check: success ping missing | No run finished: timer off, host down, or a fault before the backup began. | `systemctl list-timers wobble-backup.timer` and the journal as above. |

Some faults raise no alarm and show only in the API log (`docker compose … logs api`). No line holds an address, code, token or name:

| Log line | Meaning | What to do |
|---|---|---|
| `mail send failed (sign-in \| sign-out-others \| account-deletion): …` | A mail did not go out; the player saw an error. `smtp=` is the answer of the mail server. | `EAUTH`, `ECONNECTION`, `ETIMEDOUT`: check the SMTP settings and the mail provider. `EENVELOPE` or `ERECIPIENT` alone: one address was refused. |
| `match sweep failed: …` | The run that settles overdue match tickets failed. It runs again after 30 s. | If it repeats, check the database. |
| `ranked ticket failed: …` or `ranked ticket void failed: …` | A ranked pair got no ticket, or a broken pairing kept its ticket. | If it repeats, check the database. |
| `database write check failed: …` | See the alarm above. | As above. |

First checks on the host after a `/fail` (for an alert of check "API" only, start with `ps` and `curl`; for `Spiel`, with `ps` and the `edge-caddy` container):

```sh
docker compose -f /srv/wobble-beach/repo/deploy/docker-compose.yml ps
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8093/healthz
docker compose -f /srv/wobble-beach/repo/deploy/docker-compose.yml logs --tail=100 api
```

`ps` shows `healthy` per service; `curl` checks the API without the edge proxy. On database errors the API log shows `health check failed: database …`; on a lock, `cloud and accounts locked at start: …` or `account deletion failed after its fence commit; …` (see [Account operations](account-operations.md#separate-deletion-journal-and-restore)). If the API answers but the public address does not, check the `edge-caddy` container and the Wobble snippet. Never print the expanded Compose config; it contains secrets.

### Connect-failure reports

Failed online connection attempts are single JSON lines with `event: "connect-failure"` in the API log:

```sh
docker compose -f deploy/docker-compose.yml logs --since 1h api | grep '"event":"connect-failure"'
```

Reports hold failure reason, role (`host`, `guest`, `quick`), duration (ms), reached ICE/gathering states, local and remote candidate types, build hash and coarse browser family. No addresses, room codes, account or device ids, or full user agent. Handshake failures leave the ICE fields empty: the already open link does not expose that history.

`POST /api/connect-failures` accepts at most 1024 bytes, two reports per minute per client address (IPv6 per /64, counters in memory only) and ten per minute in total per API instance. The global quota stores no IP or device keys. The route answers the CORS preflight and allows any origin without credentials, so cross-origin reports arrive. Invalid reports are dropped; a failed send does not change the player's view. Unreported: match stats, player aborts, in-match reconnects. Each failed automatic quick-pairing attempt may report separately.

#### Daily connection counts (#2581)

The log line goes away with each deploy. The API therefore also keeps anonymous daily counts in the table `connect_outcome_daily` (migration `054_connect_outcomes.sql`): one row per UTC day, `kind` (`failure` or `success`), `key` (the failure reason, or the path in use: `host`, `srflx`, `prflx`, `relay`), time bucket (`lt1s`, `1-3s`, `3-10s`, `10-30s`, `ge30s`) and `count`. A failure report raises its count next to the log line. A client that opens a link sends one `POST /api/connect-successes` with exactly two fields, `path` and `elapsedMs` (the time from the start of the attempt to the open link); the server stores the path and the bucket and drops the milliseconds. No row per event, no time finer than the day, no address, room code, account or device id, build, browser or user agent: the success body carries none of them and the route reads nothing else of the request. A body with another field is refused with 400.

The route accepts at most 128 bytes, 4 reports per minute per client address (IPv6 per /64) and 30 per minute in total, separate from the failure budgets. A client sends one per link, so these are well above normal play; a flood stays at 30 small writes a minute. A day holds at most 18 keys times 5 buckets (90 rows). Writers delete rows older than 30 days at most once an hour. A failed or slow write never changes the answer (204) and never delays the player: the client does not wait for it. Older clients send no success report; an older API answers 404 to a newer client, which ignores it. Counts from days before the deploy are missing, and a request the budget refuses is not counted, so every number is a lower bound.

Read the last 30 days (failures by reason and successes by path, per day), on the server host:

```sh
docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -c "
  SELECT day, kind, key, sum(count) AS n FROM connect_outcome_daily
  WHERE day >= to_char(now() AT TIME ZONE 'UTC' - interval '29 days', 'YYYY-MM-DD')
  GROUP BY day, kind, key ORDER BY day DESC, kind, key"
```

Add `bucket` to the `SELECT` and `GROUP BY` for the time to link. The failure rate of a day is the failures divided by failures plus successes; the relay share is `relay` over all successes. Admins see the relay share and the failures by reason of the last 30 days in the game: Admin, tab **Connections** ([admin.md](admin.md#connections-and-relay-data)).

## Pin images and pnpm

All base images are pinned to the multi-arch index digest (`image:tag@sha256:...`); the tag is for readability, the digest decides. Affected: `node:22-alpine` (`deploy/Dockerfile.web`, `packages/server/Dockerfile`), `caddy:2-alpine` (`deploy/Dockerfile.web`), `postgres:16-alpine` and `coturn/coturn:4.18.0-r0` (`deploy/docker-compose.yml`). pnpm is pinned through `packageManager` in `package.json` with `+sha512.<hex>`; Corepack checks the tarball against this hash in the Dockerfiles (`corepack enable`) and locally.

Decision: manual updates, no Renovate. One maintainer, four images and one pnpm pin change rarely; a bot would add work and PR noise. Once a quarter, and on security advisories for an image:

1. Get the digest of the index (not of one platform) for the tag: `docker buildx imagetools inspect <image:tag>`, line `Digest:`. For a new version, change the tag in the file first.
2. Put the digest after the tag (`image:tag@sha256:...`) and update every occurrence (`grep -rn "FROM\|image:" deploy packages/server/Dockerfile`).
3. pnpm: `npm view pnpm@<version> dist.integrity` returns `sha512-<base64>`. Convert it to hex (`node -e 'console.log(Buffer.from(process.argv[1].replace("sha512-",""),"base64").toString("hex"))' <integrity>`) and set `"packageManager": "pnpm@<version>+sha512.<hex>"`.
4. Check `pnpm install --frozen-lockfile`, `docker compose -f deploy/docker-compose.yml build` and a test start with its own project name (`-p`). Production is linux/amd64; the index digest covers all platforms.
5. GitHub Actions: every `uses:` line in `.github/workflows/ci.yml` is pinned to the commit SHA, with the exact version as a comment after it (`actions/checkout@<sha> # v4.4.0`). Decision (#1867): SHA instead of a major tag, so a moved tag brings no foreign code into CI; the risk is small (only `contents: read`, no secrets), but the pin also costs only this upkeep. Get the SHA with `gh api repos/<owner>/<action>/commits/<tag> -q .sha`, then change the line and the comment.

## Container hardening

Every service in `deploy/docker-compose.yml` sets `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]` and `read_only: true`; only the capabilities and writable paths below come back. Only the named volumes `pgdata` and `deletions` persist (mounts and paths unchanged).

| Service | Capabilities added back | Writable paths |
| --- | --- | --- |
| `web` | `NET_BIND_SERVICE` | tmpfs `/data`, `/config` |
| `api` | none | tmpfs `/tmp`, volume `deletions` at `/var/lib/wobble-deletions` |
| `db` | `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETUID`, `SETGID` | tmpfs `/run/postgresql`, `/tmp`, volume `pgdata` |
| `coturn` | `NET_BIND_SERVICE` | tmpfs `/run/coturn` (existing) |

Why each one is there:

- `web`: runs as user 65532 (`USER` in `deploy/Dockerfile.web`) and listens on 8080 inside the container, since a non-root user cannot bind port 80; the host port stays `WEB_PORT` (default 8092). A `SITE_ADDRESS=:80` left in `deploy/.env` from an older setup now fails with `permission denied`; remove it or set `:8080`. The Caddy binary in `caddy:2-alpine` carries a file capability for `cap_net_bind_service`, so with `cap_drop: [ALL]` the kernel refuses to exec it (`exec /usr/bin/caddy: operation not permitted`) unless the capability stays in the bounding set. `/data` and `/config` (tmpfs, owned by 65532) are Caddy's state directories; in plain-HTTP edge mode they hold only the autosaved config.
- `api`: runs as `node` and binds port 3000, so it needs no capability. `/tmp` is for Node scratch files. The journal volume is writable by `node` as before.
- `db`: the entrypoint starts as root, fixes ownership and mode of the data directory, then drops to `postgres`: `CHOWN`, `FOWNER` (the `chmod`; without it `chmod: ... Operation not permitted`), `DAC_OVERRIDE` (reading a data directory it does not own while fixing it; without it a restart on an existing data directory fails) and `SETUID`/`SETGID` (the drop). `/run/postgresql` holds socket and lock file, `/tmp` temporary files.
- `coturn`: `turnserver` also has a file capability (same rule as Caddy). It listens on 3478 and keeps the secret file in the existing `/run/coturn` tmpfs. The warning `Cannot create pid file: /var/run/turnserver.pid` is harmless.

After a change to these keys, recreate the service (`docker compose -f deploy/docker-compose.yml up -d --force-recreate <service>`) and read its logs for `Permission denied`, `Operation not permitted` and `Read-only file system`. A new writable path that the process needs is added as a `tmpfs` entry; do not turn `read_only` off.

## Resource and log limits

| Service | `mem_limit` | `pids_limit` |
| --- | --- | --- |
| `web` | 128m | 64 |
| `api` | 512m | 128 |
| `db` | 512m | 128 |
| `coturn` | 256m | 128 |

The limits are generous for the current load (the database holds about 9 MB). The kernel kills a container at its memory limit and `restart: unless-stopped` restarts it; raise a value in `deploy/docker-compose.yml` if `docker stats` shows a service close to it. Every service uses the `json-file` log driver with `max-size: 10m` and `max-file: "3"` (at most 30 MB of logs each), set in Compose, independent of `/etc/docker/daemon.json`.

## API shutdown

On `SIGTERM` or `SIGINT` the API closes the HTTP server (signaling sockets get a close frame), flushes the room metrics and ends the database pool. If this takes longer than 20 seconds (`SHUTDOWN_DEADLINE_MS`), the process logs `shutdown exceeded 20000 ms, forcing exit` and exits with code 1. Compose gives the container 30 seconds (`stop_grace_period`) before `SIGKILL` and runs `init: true` so that no zombie processes stay behind. Clients reconnect by themselves after the close frame.

## Image labels

Both images carry `org.opencontainers.image.version` and `org.opencontainers.image.revision`, passed by Compose as build arguments from `APP_VERSION` and `GIT_SHA` (without them both read `unknown`). `deploy/deploy.sh` sets both from `VERSION` and `git rev-parse HEAD` before it builds. The `api` image also sets `APP_VERSION` in its environment, and `/healthz` reports it as `version`. Manual build:

```
APP_VERSION=$(cat VERSION) GIT_SHA=$(git rev-parse HEAD) docker compose -f deploy/docker-compose.yml build
docker inspect --format '{{json .Config.Labels}}' <container-or-image>
```

## API image

The `api` image has two stages. The build stage installs all dependencies and bundles `packages/server/src` (with `@wobble/shared` and the client codecs it needs) into `packages/server/dist/*.mjs` with esbuild (`pnpm --filter @wobble/server build`). The runtime stage installs production dependencies only and copies `dist/` and `migrations/`: no client source, no `tsx`, no test tooling. The server starts with `node dist/main.mjs`. A new runtime dependency of `packages/server` must be added to the `--external:` list of the `build` script, or esbuild bundles it. The operations scripts run from `dist/`: `node dist/journal-init.mjs`, `node dist/smtp-check.mjs`, `node dist/account-role.mjs`, `node dist/migrate.mjs`, `node dist/economy-report.mjs` (see `docs/account-operations.md`). `pnpm journal:init` and the others still work in a development checkout.

## Postgres pool

The API pool is bounded. A connection drop during a request fails only that request (log `pg pool error …`); the process keeps running. Requests that get no client, no lock or no answer in time get `503 cloud-unavailable`. The values are in `packages/server/src/config.ts` (`DEFAULT_POOL_CONFIG`) and can be overridden in `deploy/.env` (positive integers; empty = default; invalid = start error):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PG_POOL_MAX` | `10` | maximum number of pool clients |
| `PG_CONNECT_TIMEOUT_MS` | `5000` | wait for a free client |
| `PG_STATEMENT_TIMEOUT_MS` | `30000` | server-side limit per statement (migrations excepted) |
| `PG_LOCK_TIMEOUT_MS` | `5000` | wait of login, redeem and deletion-link requests for the deletion journal lock |
