#!/bin/sh
# Reports public-origin health to healthchecks.io (see docs/deploy.md, "Health route, request log and monitoring").
# Two independent checks through the edge proxy (including Caddy and TLS). Each sends a success ping
# or a /fail ping to its own ping URL. Only curl, no Bashisms.
#
# HEALTHCHECK_API_PING_URL  Check "API": GET /api/healthz, expects 200 and "cloud":true in the body.
# HEALTHCHECK_WEB_PING_URL  Check "Spiel": GET /, expects 200 and the marker id="wrap" from index.html.
#                           Ping URLs are secret (only in deploy/.env on the host). Empty: skip the check.
# SITE_ORIGIN               Default https://wobble-beach.gg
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

# check <name> <ping-url> <probe-url> <body-marker>
check() {
  name="$1"
  ping_url="${2%/}"
  [ -n "$ping_url" ] || return 0
  suffix="/fail"; state="FAIL"
  # Healthy: status 200 (-f) and the body marker.
  if curl -fsS -m 10 -o "$body" "$3" 2>/dev/null && grep -qF "$4" "$body"; then suffix=""; state="ok"; fi
  printf '%s %s\n' "$name" "$state"
  # Pass the URL to curl through stdin (-K -) so it stays out of the process list.
  # Flags per the healthchecks.io shell-script docs: -m 10 --retry 5.
  printf 'url = "%s%s"\n' "$ping_url" "$suffix" | curl -fsS -m 10 --retry 5 -o /dev/null -K - || { rc=1; printf '%s ping-error\n' "$name"; }
}

check api "${HEALTHCHECK_API_PING_URL:-}" "$SITE_ORIGIN/api/healthz" '"cloud":true'
check web "${HEALTHCHECK_WEB_PING_URL:-}" "$SITE_ORIGIN/" 'id="wrap"'
exit "$rc"
