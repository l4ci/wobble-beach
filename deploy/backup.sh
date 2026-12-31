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
# Folder of the dumps that deploy/migrate.sh writes before a deployment; same default as there.
pre_deploy_dir="$(env_value BACKUP_PRE_DEPLOY_DIR /srv/wobble-beach/backups)"
[[ "$pre_deploy_dir" = /* ]] || die 'invalid local backup settings'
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
# Curl-config delimiters are rejected rather than interpreted. The URL goes to curl on stdin, not in argv.
ping_url="$(env_value BACKUP_DEADMAN_URL '')"
valid_ping_url() { [[ "$ping_url" = https://* && "$ping_url" != *[\"\\$'\r\n']* ]]; }
send_ping() { printf 'url = "%s"\n' "$1" | curl -fsS -m 30 -o /dev/null -K - >/dev/null 2>&1; }
compose=(docker compose -f deploy/docker-compose.yml)
stem="$backup_dir/backup-$(date -u +%Y%m%dT%H%M%SZ)-$$"
dump="$stem.dump"
journal="$stem-journal.jsonl"

# Seconds since 1970 for a UTC name stamp. GNU date on the host, BSD date in local fixtures.
# The round trip rejects invalid dates.
stamp_seconds() {
  local stamp="$1" iso parsed
  iso="${stamp:0:4}-${stamp:4:2}-${stamp:6:2} ${stamp:9:2}:${stamp:11:2}:${stamp:13:2} UTC"
  parsed="$(date -u -d "$iso" '+%s %Y%m%dT%H%M%SZ' 2>/dev/null ||
    date -j -u -f '%Y%m%dT%H%M%SZ' "$stamp" '+%s %Y%m%dT%H%M%SZ' 2>/dev/null)" || return 1
  [[ "$parsed" =~ ^([0-9]+)\ (.*)$ && "${BASH_REMATCH[2]}" = "$stamp" ]] || return 1
  printf '%s' "${BASH_REMATCH[1]}"
}

# Local retention. Runs at the end of a good run and, from cleanup, after a failed one.
# Only our exact finished names are eligible, never cutover/rollback/env copies.
prune_local() {
  local list="$stem.retention.partial" old name newest_dump='' newest_journal='' now seconds failed=0
  # The newest finished dump and journal copy stay at any age: during a long outage they are the last good ones.
  # The glob is sorted and the name starts with the UTC time.
  for old in "$backup_dir"/backup-*; do
    [[ -f "$old" && ! -L "$old" ]] || continue
    name="${old##*/}"
    if [[ "$name" =~ ^backup-[0-9]{8}T[0-9]{6}Z-[0-9]+\.dump$ ]]; then newest_dump="$name"; fi
    if [[ "$name" =~ ^backup-[0-9]{8}T[0-9]{6}Z-[0-9]+-journal\.jsonl$ ]]; then newest_journal="$name"; fi
  done
  # Materialize the list: a failed find inside process substitution would be invisible.
  find "$backup_dir" -maxdepth 1 -type f -mmin +"$((10#$keep_days * 1440))" -print0 > "$list" || failed=1
  while IFS= read -r -d '' old; do
    name="${old##*/}"
    [[ "$name" =~ ^backup-[0-9]{8}T[0-9]{6}Z-[0-9]+(\.dump|-journal\.jsonl)(\.age)?$ ]] || continue
    case "${name%.age}" in "$newest_dump"|"$newest_journal") continue ;; esac
    rm -f -- "$old" || failed=1
  done < "$list"
  rm -f -- "$list"
  # Dumps made before a deployment: 14 days by the time in the name (#3157). Nothing restores them
  # automatically (`deploy.sh rollback` switches images only). The dump of a running deployment is minutes old.
  now="$(date -u +%s)"
  for old in "$pre_deploy_dir"/pre-deploy-*.sql.gz; do
    [[ -f "$old" && ! -L "$old" && "${old##*/}" =~ ^pre-deploy-([0-9]{8}T[0-9]{6}Z)\.sql\.gz$ ]] || continue
    seconds="$(stamp_seconds "${BASH_REMATCH[1]}")" || continue
    if (( now - seconds > 14 * 86400 )); then rm -f -- "$old" || failed=1; fi
  done
  return "$failed"
}

# Every failed run from here on reports itself (#3155). A run that never gets here is caught by the missing success ping.
cleanup() {
  local code=$?
  [ -z "$partial" ] || rm -f -- "$partial"
  if [ "$code" != 0 ] && valid_ping_url; then
    send_ping "${ping_url%/}/fail" || printf 'backup.sh: failure ping not sent\n' >&2
  fi
  if [ "$code" != 0 ]; then
    prune_local || printf 'backup.sh: old local files not all removed\n' >&2
  fi
}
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
partial="$dump.partial"
"${compose[@]}" exec -T db pg_dump -Fc -U wobble --no-owner --no-privileges wobble > "$partial"
[ -s "$partial" ] || die 'dump was empty'
mv -- "$partial" "$dump"
phase='journal copy'
partial="$journal.partial"
# Read only: never initialize, truncate, replace or write the live deletion journal.
# A one-off container reads it, so the copy also works while `api` is down. `cat` replaces the server command.
journal_code=0
"${compose[@]}" run --rm --no-deps -T api cat /var/lib/wobble-deletions/journal.jsonl \
  < /dev/null > "$partial" 2>/dev/null || journal_code=$?
copies=("$dump")
if [ "$journal_code" = 0 ]; then
  mv -- "$partial" "$journal"
  copies+=("$journal")
else
  rm -f -- "$partial"
  printf 'backup.sh: journal copy failed (exit %s); the database dump is still transferred\n' "$journal_code" >&2
fi
partial=""

recipient="$(env_value BACKUP_AGE_RECIPIENT '')"
[ -n "$recipient" ] || die 'missing age recipient; push refused, local copies retained'
phase='encryption'
for plain in "${copies[@]}"; do
  partial="$plain.age.partial"
  age -r "$recipient" -o "$partial" "$plain" >/dev/null
  [ -s "$partial" ] || die 'encrypted output was empty'
  mv -- "$partial" "$plain.age"
  partial=""
done

target="$(env_value BACKUP_TARGET '')"
ssh_key="$(env_value BACKUP_SSH_KEY '')"
known_hosts="$(env_value BACKUP_KNOWN_HOSTS '')"
# Keep target validation strict; the path is relative to the server's SFTP view.
[[ "$target" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*:/[a-zA-Z0-9_./-]*$ ]] ||
  die 'invalid backup target; local copies retained'
[[ "$ssh_key" =~ ^/[a-zA-Z0-9_./-]+$ && "$known_hosts" =~ ^/[a-zA-Z0-9_./-]+$ ]] ||
  die 'invalid SSH file paths; local copies retained'
# Default 14 days (#1378, #1867): off-host dumps also hold deleted accounts. Only an explicit 0 keeps them indefinitely.
remote_keep_days="$(env_value BACKUP_REMOTE_KEEP_DAYS 14)"
[[ "$remote_keep_days" =~ ^(0|[1-9][0-9]{0,3})$ ]] ||
  die 'invalid remote retention settings; local copies retained'
remote_host="${target%%:*}"
remote_dir="${target#*:}"
sftp_batch() {
  # Local basenames keep arbitrary local directory characters out of the batch language.
  # Do not inspect parents of remote_dir: the server may expose a chrooted SFTP view.
  (cd "$backup_dir" && exec sftp -b - -F /dev/null -i "$ssh_key" \
    -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=30 \
    -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
    -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$known_hosts" \
    -o GlobalKnownHostsFile=/dev/null "$remote_host")
}
for plain in "${copies[@]}"; do
  cipher="$plain.age"
  name="${cipher##*/}"
  phase='push upload'
  printf 'cd "%s"\nput "%s" "%s.partial"\n' "$remote_dir" "$name" "$name" |
    sftp_batch >/dev/null 2>&1
  phase='push rename'
  printf 'cd "%s"\nrename "%s.partial" "%s"\n' "$remote_dir" "$name" "$name" |
    sftp_batch >/dev/null 2>&1
done

if [ "$remote_keep_days" != 0 ]; then
  phase='remote retention list'
  listing="$(printf 'cd "%s"\nls -1\n' "$remote_dir" | sftp_batch 2>/dev/null)"
  phase='remote retention selection'
  now="$(date -u +%s)"
  removals=""
  # Without a new journal copy, the newest one on the target stays at any age.
  kept=""
  if [ "$journal_code" != 0 ]; then
    kept="$(grep -E '^backup-[0-9]{8}T[0-9]{6}Z-[0-9]+-journal\.jsonl\.age$' <<< "$listing" | sort | tail -n 1 || true)"
  fi
  while IFS= read -r name; do
    # Ignore prompts, partials, plaintext and all names not owned by this job.
    [[ "$name" =~ ^backup-([0-9]{8}T[0-9]{6}Z)-[0-9]+(\.dump|-journal\.jsonl)\.age$ ]] || continue
    seconds="$(stamp_seconds "${BASH_REMATCH[1]}")" || continue
    [ "$name" != "$kept" ] || continue
    if (( now - seconds > 10#$remote_keep_days * 86400 )); then
      printf -v removals '%srm "%s"\n' "$removals" "$name"
    fi
  done <<< "$listing"
  if [ -n "$removals" ]; then
    phase='remote retention remove'
    printf 'cd "%s"\n%s' "$remote_dir" "$removals" | sftp_batch >/dev/null 2>&1
  fi
fi

phase='retention'
prune_local || on_error "$?"

if [ "$journal_code" != 0 ]; then
  phase='journal copy'
  on_error "$journal_code"
fi

phase='success ping'
if [ -n "$ping_url" ]; then
  valid_ping_url || die 'invalid dead-man URL'
  # `||`: a failure inside a function does not reach the ERR trap.
  send_ping "$ping_url" || on_error "$?"
else
  printf 'backup.sh: no BACKUP_DEADMAN_URL, so a missing or failed backup raises no alarm\n' >&2
fi
printf 'backup.sh: complete\n'
