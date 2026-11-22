#!/usr/bin/env bash
# Pre-deploy step: dump the database, then apply pending migrations in a one-off container.
# deploy/deploy.sh runs it between its build and the recreate of `api` (skip with --no-migrate). Do not
# build by hand before deploy.sh: the rollback images must be tagged first. If a migration fails, this
# script fails and the running api container stays on the old image. Details: docs/deploy.md, "Datenbank-Migrationen".
# Exit codes: 3 = no dump (db not running or healthy, or the dump failed), nothing migrated; other non-zero =
# the migration failed after a good dump (dist/migrate.mjs exits 1).
#
# Only the database is dumped. The deletion journal (a separate volume) is never touched by this script.
# Where dumps are kept and for how long is not decided here (BACKUP_DIR defaults to a host directory).
set -euo pipefail

cd "$(dirname "$0")/.."
compose=(docker compose -f deploy/docker-compose.yml)
backup_dir="${BACKUP_DIR:-/srv/wobble-beach/backups}"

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
[ -s "$dump" ] || { echo "migrate.sh: dump is empty" >&2; rm -f "$dump"; exit 3; }
trap - ERR
echo "migrate.sh: dump written to $dump"

"${compose[@]}" run --rm --no-deps api node dist/migrate.mjs
