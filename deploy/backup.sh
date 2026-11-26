#!/usr/bin/env bash
# Daily database + separate deletion-journal backup. Installation and restore: docs/deploy.md.
# No secrets are sourced or logged. Only ciphertext leaves the host; the age identity stays off-host.
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."
repo="$(pwd -P)"
config="${BACKUP_CONFIG_FILE:-/etc/wobble-beach-backup.env}"
die() { printf 'backup.sh: %s (exit %s)\n' "$1" "${2:-1}" >&2; exit "${2:-1}"; }
phase='configuration'
on_error() {
  local code="$1"
  printf 'backup.sh: %s failed (exit %s); completed local files retained\n' "$phase" "$code" >&2
  exit "$code"
}
trap 'on_error "$?"' ERR

# Match deploy.sh's single-key reader, without executing any config contents.
env_value() {
  local key="$1" default="$2" line=""
  line="$(grep -E "^${key}=" "$config" | tail -n 1 || true)"
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  printf '%s' "${line:-$default}"
}

[[ "$config" = /* && -f "$config" && ! -L "$config" && -r "$config" ]] ||
  die 'config must be a readable regular file outside the checkout'
config_dir="$(cd "$(dirname "$config")" && pwd -P)"
case "$config_dir/" in "$repo/"*) die 'config must be outside the checkout' ;; esac
# GNU stat on the host, BSD stat for local fixtures. No permission weakening or auto-chown.
metadata="$(stat -c '%u %a' "$config" 2>/dev/null || stat -f '%u %Lp' "$config" 2>/dev/null)"
[[ "$metadata" = '0 600' ]] || die 'config must be owned by root with mode 600'

backup_dir="$(env_value BACKUP_DIR '')"
keep_days="$(env_value BACKUP_KEEP_DAYS 14)"
[[ "$backup_dir" = /* && ! "$backup_dir" =~ ^/+$ && "$keep_days" =~ ^[1-9][0-9]{0,3}$ ]] ||
  die 'invalid local backup settings'
# Existing directories are checked, never chmodded. Only newly created directories get umask 077.
# Resolve existing aliases first so /./ and symlinks to / are rejected before filesystem writes.
if [ -d "$backup_dir" ]; then
  backup_dir="$(cd "$backup_dir" && pwd -P)"
  [[ ! "$backup_dir" =~ ^/+$ ]] || die 'invalid local backup settings'
else
  mkdir -p -- "$backup_dir"
  backup_dir="$(cd "$backup_dir" && pwd -P)"
  [[ ! "$backup_dir" =~ ^/+$ ]] || die 'invalid local backup settings'
fi
directory_mode="$(stat -c '%a' "$backup_dir" 2>/dev/null || stat -f '%Lp' "$backup_dir" 2>/dev/null)"
[[ "$directory_mode" = 700 ]] || die 'backup directory must already have mode 700'
# Kernel releases the lock when the last descriptor closes, including after SIGKILL/reboot.
# Leave the lock file in place: unlinking it would let another run lock a different inode.
phase='lock'
exec 9>"$backup_dir/.backup.lock"
flock -n 9
partial=""
cleanup() { [ -z "$partial" ] || rm -f -- "$partial"; }
trap cleanup EXIT
trap 'on_error 129' HUP
trap 'on_error 130' INT
trap 'on_error 143' TERM

# The lock excludes an active writer. Remove only abandoned files with our exact names.
phase='stale partial cleanup'
for stale in "$backup_dir"/backup-*.partial; do
  name="${stale##*/}"
  if [[ -f "$stale" && ! -L "$stale" && "$name" =~ ^backup-[0-9]{8}T[0-9]{6}Z-[0-9]+(\.dump(\.age)?|-journal\.jsonl(\.age)?|\.retention)\.partial$ ]]; then
    rm -f -- "$stale"
  fi
done

phase='dump'
compose=(docker compose -f deploy/docker-compose.yml)
stem="$backup_dir/backup-$(date -u +%Y%m%dT%H%M%SZ)-$$"
dump="$stem.dump"
journal="$stem-journal.jsonl"
partial="$dump.partial"
"${compose[@]}" exec -T db pg_dump -Fc -U wobble --no-owner --no-privileges wobble > "$partial"
[ -s "$partial" ] || die 'dump was empty'
mv -- "$partial" "$dump"
phase='journal copy'
partial="$journal.partial"
# Read only: never initialize, truncate, replace or write the live deletion journal.
"${compose[@]}" exec -T api cat /var/lib/wobble-deletions/journal.jsonl > "$partial" 2>/dev/null
mv -- "$partial" "$journal"
partial=""

recipient="$(env_value BACKUP_AGE_RECIPIENT '')"
[ -n "$recipient" ] || die 'missing age recipient; push refused, local copies retained'
phase='encryption'
for plain in "$dump" "$journal"; do
  partial="$plain.age.partial"
  age -r "$recipient" -o "$partial" "$plain" >/dev/null
  [ -s "$partial" ] || die 'encrypted output was empty'
  mv -- "$partial" "$plain.age"
  partial=""
done

target="$(env_value BACKUP_TARGET '')"
ssh_key="$(env_value BACKUP_SSH_KEY '')"
known_hosts="$(env_value BACKUP_KNOWN_HOSTS '')"
# rsync starts a remote shell. Restrict the target and SSH file paths to literal safe tokens.
[[ "$target" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*:/[a-zA-Z0-9_./-]*$ ]] ||
  die 'invalid backup target; local copies retained'
[[ "$ssh_key" =~ ^/[a-zA-Z0-9_./-]+$ && "$known_hosts" =~ ^/[a-zA-Z0-9_./-]+$ ]] ||
  die 'invalid SSH file paths; local copies retained'
phase='push'
rsync --protect-args -e "ssh -F /dev/null -i $ssh_key -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=30 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$known_hosts -o GlobalKnownHostsFile=/dev/null" \
  -- "$dump.age" "$journal.age" "$target" >/dev/null 2>&1

phase='retention'
# Only our exact finished names are eligible, never cutover/rollback/pre-deploy/env copies.
# Materialize the list: a failed find inside process substitution would be invisible to set -e.
partial="$stem.retention.partial"
find "$backup_dir" -maxdepth 1 -type f -mmin +"$((10#$keep_days * 1440))" -print0 > "$partial"
while IFS= read -r -d '' old; do
  name="${old##*/}"
  if [[ "$name" =~ ^backup-[0-9]{8}T[0-9]{6}Z-[0-9]+(\.dump|-journal\.jsonl)(\.age)?$ ]]; then
    rm -f -- "$old"
  fi
done < "$partial"
rm -f -- "$partial"
partial=""

phase='success ping'
ping_url="$(env_value BACKUP_DEADMAN_URL '')"
if [ -n "$ping_url" ]; then
  # Pass the URL on stdin, not in argv. Reject curl-config delimiters rather than interpret them.
  [[ "$ping_url" = https://* && "$ping_url" != *[\"\\$'\r\n']* ]] || die 'invalid dead-man URL'
  printf 'url = "%s"\n' "$ping_url" | curl -fsS -m 30 -o /dev/null -K - >/dev/null 2>&1
fi
printf 'backup.sh: complete\n'
