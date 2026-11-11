#!/bin/sh
# Meldet den Zustand der öffentlichen Adresse an healthchecks.io (siehe docs/deploy.md, "Externes Monitoring").
# Zwei unabhängige Prüfungen über den Edge-Proxy (deckt Caddy und TLS mit ab). Je Prüfung folgt ein Erfolgs-Ping
# oder ein /fail-Ping an die eigene Ping-URL. Nur curl, kein Bashismus.
#
# HEALTHCHECK_API_PING_URL  Check "API": GET /api/healthz, erwartet 200 und "cloud":true im Body.
# HEALTHCHECK_WEB_PING_URL  Check "Spiel": GET /, erwartet 200 und den Marker id="wrap" aus index.html.
#                           Die Ping-URLs sind geheim (nur in deploy/.env auf dem Host). Leer: Prüfung entfällt.
# SITE_ORIGIN               Standard https://wobble-beach.gg
#
# Je Prüfung steht eine Zeile auf stdout (im Journal): `api ok`, `web FAIL`, bei einem Ping-Fehler `api ping-error`.
# Die Ping-URL erscheint nie in der Ausgabe.
# Exit 0, wenn alle Pings ankamen (auch /fail); sonst 1, damit systemd den Lauf als fehlgeschlagen zeigt.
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
  # Gesund: Status 200 (-f) und der Marker im Body.
  if curl -fsS -m 10 -o "$body" "$3" 2>/dev/null && grep -qF "$4" "$body"; then suffix=""; state="ok"; fi
  printf '%s %s\n' "$name" "$state"
  # Die URL geht über stdin an curl (-K -), damit sie nicht in der Prozessliste steht.
  # Flags nach der healthchecks.io-Doku für Shell-Skripte: -m 10 --retry 5.
  printf 'url = "%s%s"\n' "$ping_url" "$suffix" | curl -fsS -m 10 --retry 5 -o /dev/null -K - || { rc=1; printf '%s ping-error\n' "$name"; }
}

check api "${HEALTHCHECK_API_PING_URL:-}" "$SITE_ORIGIN/api/healthz" '"cloud":true'
check web "${HEALTHCHECK_WEB_PING_URL:-}" "$SITE_ORIGIN/" 'id="wrap"'
exit "$rc"
