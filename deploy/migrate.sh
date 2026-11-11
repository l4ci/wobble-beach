#!/usr/bin/env bash
# Pre-deploy step: dump the database, then apply pending migrations in a one-off container.
# Run it after `docker compose build api` and before `up -d api`. If a migration fails, this script fails
# and the running api container stays on the old image. Details: docs/deploy.md, "Datenbank-Migrationen".
#
# Only the database is dumped. The deletion journal (a separate volume) is never touched by this script.
# Where dumps are kept and for how long is not decided here (BACKUP_DIR defaults to a host directory).
set -euo pipefail

cd "$(dirname "$0")/.."
compose=(docker compose -f deploy/docker-compose.yml)
backup_dir="${BACKUP_DIR:-/srv/wobble-beach/backups}"

umask 077
mkdir -p "$backup_dir"
dump="$backup_dir/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"

"${compose[@]}" up -d --wait db
trap 'rm -f "$dump"' ERR
"${compose[@]}" exec -T db pg_dump -U wobble --no-owner --no-privileges wobble | gzip > "$dump"
gzip -t "$dump"
[ -s "$dump" ] || { echo "migrate.sh: dump is empty" >&2; exit 1; }
trap - ERR
echo "migrate.sh: dump written to $dump"

"${compose[@]}" run --rm --no-deps api node_modules/.bin/tsx src/migrate.ts
