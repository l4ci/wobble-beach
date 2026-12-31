#!/bin/sh
# Reports public-origin health to healthchecks.io (see docs/deploy.md, "Health route, request log and monitoring").
# Two independent checks through the edge proxy (including Caddy and TLS). Each sends a success ping
# or a /fail ping to its own ping URL. Only curl, no Bashisms.
#
# HEALTHCHECK_API_PING_URL  Check "API": GET /api/healthz, expects 200 and "cloud":true in the body.
# HEALTHCHECK_WEB_PING_URL  Check "Spiel": GET /, expects 200 and the marker id="wrap" from index.html.
#                           Ping URLs are secret (only in deploy/.env on the host). Empty: skip the check.
# SITE_ORIGIN               Default https://wobble-beach.gg
# The check "API" also fails (#3155) when the body says "dbWrite":false (the database takes no writes) or a disk of
# this host is nearly full. Both leave the public status at 200, so the game stays online.
# HEALTHCHECK_DISK_PATHS        Space-separated paths whose file systems are checked. Default /
# HEALTHCHECK_DISK_MAX_PERCENT  Used space, in percent, from which a disk counts as full. Default 90
#
# Each check writes one stdout line (in the journal): `api ok`, `web FAIL`, or `api ping-error` on a ping error.
# The ping URL never appears in output.
# Exit 0 if all pings arrived (including /fail); otherwise 1 so systemd marks the run as failed.
set -eu

SITE_ORIGIN="${SITE_ORIGIN:-https://wobble-beach.gg}"
SITE_ORIGIN="${SITE_ORIGIN%/}"

body="$(mktemp)"
trap 'rm -f "$body"' EXIT
rc=0

# Succeeds, with one line per fault, when something is wrong that the public status does not show.
server_faults() {
  found=1
  if grep -qF '"dbWrite":false' "$body"; then printf 'database-write FAIL\n'; found=0; fi
  for path in ${HEALTHCHECK_DISK_PATHS:-/}; do
    used="$(df -P "$path" 2>/dev/null | awk 'NR == 2 { sub(/%/, "", $5); print $5 }')"
    # An unreadable value or limit counts as a fault: the check must not pass in silence.
    [ -n "$used" ] && [ "$used" -lt "${HEALTHCHECK_DISK_MAX_PERCENT:-90}" ] 2>/dev/null || { printf 'disk FAIL %s\n' "$path"; found=0; }
  done
  return "$found"
}

# check <name> <ping-url> <probe-url> <body-marker> [fault-check]
check() {
  name="$1"
  : > "$body"
  ping_url="${2%/}"
  [ -n "$ping_url" ] || return 0
  suffix="/fail"; state="FAIL"
  # Healthy: status 200 (-f) and the body marker.
  if curl -fsS -m 10 -o "$body" "$3" 2>/dev/null && grep -qF "$4" "$body"; then suffix=""; state="ok"; fi
  if [ -n "${5:-}" ] && "$5"; then suffix="/fail"; state="FAIL"; fi
  printf '%s %s\n' "$name" "$state"
  # Pass the URL to curl through stdin (-K -) so it stays out of the process list.
  # Flags per the healthchecks.io shell-script docs: -m 10 --retry 5.
  printf 'url = "%s%s"\n' "$ping_url" "$suffix" | curl -fsS -m 10 --retry 5 -o /dev/null -K - || { rc=1; printf '%s ping-error\n' "$name"; }
}

check api "${HEALTHCHECK_API_PING_URL:-}" "$SITE_ORIGIN/api/healthz" '"cloud":true' server_faults
check web "${HEALTHCHECK_WEB_PING_URL:-}" "$SITE_ORIGIN/" 'id="wrap"'
exit "$rc"
