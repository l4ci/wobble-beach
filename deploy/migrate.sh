#!/usr/bin/env bash
# Pre-deploy step: dump the database, then apply pending migrations in a one-off container.
# deploy/deploy.sh runs it between its build and the recreate of `api` (skip with --no-migrate). Do not
# build by hand before deploy.sh: the rollback images must be tagged first. If a migration fails, this
# script fails and the running api container stays on the old image. Details: docs/deploy.md, "Database migrations".
# Exit codes: 3 = no dump (db not running or healthy, or the dump failed, is empty or truncated), nothing
# migrated; other non-zero = the migration failed after a good dump (dist/migrate.mjs exits 1).
#
# Only the database is dumped. The deletion journal (a separate volume) is never touched by this script.
# Retention: after a good dump, at most KEEP_DUMPS (3) pre-deploy dumps stay, this run's included, and every
# other dump older than KEEP_DUMP_DAYS (14) days goes even when it is among them: deleted accounts must leave
# the dumps after 14 days (#1378). The dump of this run always stays. Other files in BACKUP_DIR (e.g. env-* copies) are never touched.
set -euo pipefail

cd "$(dirname "$0")/.."
compose=(docker compose -f deploy/docker-compose.yml)
backup_dir="${BACKUP_DIR:-/srv/wobble-beach/backups}"
keep_dumps="${KEEP_DUMPS:-3}"
keep_dump_days="${KEEP_DUMP_DAYS:-14}"
[[ "$keep_dumps" =~ ^[1-9][0-9]*$ && "$keep_dump_days" =~ ^[0-9]+$ ]] ||
  { echo "migrate.sh: KEEP_DUMPS must be 1 or more, KEEP_DUMP_DAYS 0 or more" >&2; exit 3; }

# Removes old dumps other than this run's: everything past the newest $keep_dumps by name (the name holds
# the UTC time; this run's dump counts as one) and everything older than $keep_dump_days days. Only names
# this script writes are candidates.
prune_dumps() {
  local old n=0
  printf '%s\n' "$backup_dir"/pre-deploy-*.sql.gz |
    grep -E '/pre-deploy-[0-9]{8}T[0-9]{6}Z\.sql\.gz$' | grep -vxF "$dump" | sort -r |
    while read -r old; do
      n=$((n + 1))
      if [ "$n" -ge "$keep_dumps" ] || [ -n "$(find "$old" -maxdepth 0 -type f -mmin +"$((keep_dump_days * 1440))")" ]; then
        rm -f "$old" && echo "migrate.sh: old dump removed: $old"
      fi
    done
}

dump="$backup_dir/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
trap 'rm -f "$dump"; exit 3' ERR
umask 077
mkdir -p "$backup_dir"

# `db` must already run and be healthy. This script never creates or recreates it (docs/deploy.md).
db_id="$("${compose[@]}" ps -q --status running db)"
[ -n "$db_id" ] || { echo "migrate.sh: container db is not running; start it by hand, this script does not" >&2; exit 3; }
db_health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$db_id")"
[ "$db_health" = healthy ] || { echo "migrate.sh: container db is not healthy (status: $db_health)" >&2; exit 3; }
"${compose[@]}" exec -T db pg_dump -U wobble --no-owner --no-privileges wobble | gzip > "$dump"
gzip -t "$dump"
# gzip of empty input is still about 20 bytes, so check the content: a complete plain-format dump carries
# this comment near its end. Missing means pg_dump wrote nothing or stopped early. grep reads all input
# (no -q), so gzip never gets SIGPIPE.
gzip -dc "$dump" | grep -Fx -- '-- PostgreSQL database dump complete' >/dev/null ||
  { echo "migrate.sh: dump is empty or incomplete (no completion line)" >&2; rm -f "$dump"; exit 3; }
trap - ERR
echo "migrate.sh: dump written to $dump"
prune_dumps || echo "migrate.sh: WARNING: old dumps not pruned" >&2

"${compose[@]}" run --rm --no-deps api node dist/migrate.mjs
