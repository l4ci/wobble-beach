#!/usr/bin/env bash
# Skriptgesteuertes Deployment fuer Eve (siehe docs/deploy.md, Abschnitt "Skriptgesteuertes Deployment").
#
#   deploy/deploy.sh [deploy] [--no-pull] [--no-rollback] [--no-migrate]
#   deploy/deploy.sh rollback
#   deploy/deploy.sh edge-diff
#
# Laeuft auf dem Host, nie in CI. Beruehrt nur die Container `api` und `web`
# (`--no-deps`): weder `db` noch das Loeschjournal-Volume noch Caddy. Gibt weder
# Umgebungswerte noch eine expandierte Compose-Konfiguration aus.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
COMPOSE_FILE="$HERE/docker-compose.yml"
ENV_FILE="${ENV_FILE:-$HERE/.env}"
EDGE_SNIPPET="${EDGE_SNIPPET:-/etc/caddy/wobble-beach.fun.caddy}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"
KEEP_ROLLBACK="${KEEP_ROLLBACK:-5}"
# Sicherungskopien von deploy/.env liegen ausserhalb des Checkouts (sonst ist `git status` schmutzig).
ENV_BACKUP_DIR="${ENV_BACKUP_DIR:-$(dirname "$REPO")/backups}"
KEEP_ENV_BACKUPS="${KEEP_ENV_BACKUPS:-10}"
SERVICES=(api web)   # Reihenfolge: API zuerst (siehe docs/deploy.md)

dc() { docker compose -f "$COMPOSE_FILE" "$@"; }
log() { printf '[deploy] %s\n' "$*"; }
die() { printf '[deploy] FEHLER: %s\n' "$*" >&2; exit 1; }

# Liest genau einen Schluessel aus deploy/.env, ohne die Datei zu sourcen oder auszugeben.
env_value() {
  local key="$1" default="$2" line=""
  if [ -r "$ENV_FILE" ]; then
    line="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)"
  fi
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  printf '%s' "${line:-$default}"
}

# Setzt genau einen Schluessel in deploy/.env. Gibt keine Werte aus, haelt Modus 600, legt vorher eine Sicherung
# (Modus 600) unter $ENV_BACKUP_DIR ab und ersetzt die Datei atomar (Schreiben in eine Nachbardatei, dann mv).
set_env_value() { # <key> <value>
  local key="$1" value="$2" tmp bak
  [ -r "$ENV_FILE" ] || die "$ENV_FILE fehlt"
  if [ -n "$(grep -E "^${key}=" "$ENV_FILE" || true)" ] && [ "$(env_value "$key" "")" = "$value" ]; then
    return 0   # unveraendert: keine Schreibzugriffe, keine neue Sicherung
  fi
  ( umask 077
    mkdir -p "$ENV_BACKUP_DIR"
    chmod 700 "$ENV_BACKUP_DIR" 2>/dev/null || true
    bak="$ENV_BACKUP_DIR/env-$(date -u +%Y%m%d-%H%M%S)-$$"
    cp "$ENV_FILE" "$bak"
    # Das Glob trifft mindestens die eben angelegte Sicherung.
    printf '%s\n' "$ENV_BACKUP_DIR"/env-* | sort -r | tail -n +"$((KEEP_ENV_BACKUPS + 1))" |
      while read -r old; do rm -f "$old"; done
    tmp="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
    { grep -vE "^${key}=" "$ENV_FILE" || true; printf '%s=%s\n' "$key" "$value"; } > "$tmp"
    chmod 600 "$tmp"
    mv "$tmp" "$ENV_FILE" )
}

# Build-ID des Clients in einem Web-Image (Datei /etc/wobble-build-id, siehe deploy/Dockerfile.web).
# Leere Ausgabe: Image ohne Datei (aelter als diese Funktion) oder ungueltiger Inhalt.
image_build_id() { # <image-ref>
  local id
  id="$(docker run --rm --pull=never --network none --entrypoint cat "$1" /etc/wobble-build-id 2>/dev/null | tr -d '[:space:]' || true)"
  if printf '%s' "$id" | grep -qE '^[0-9a-f]{12}$'; then printf '%s' "$id"; fi
}

# Stellt SIGNAL_BUILD_IDS auf die Build-ID des gegebenen Web-Images (nur diese eine ID). Wirkt beim naechsten
# Neuerstellen von `api`, auch bei spaeteren manuellen `docker compose up`, weil der Wert in deploy/.env steht.
# Ohne ID (altes Image) oder bei SIGNAL_BUILD_GUARD=off wird die Liste geleert (= jede wohlgeformte ID gilt).
apply_build_ids() { # <web-image-ref or empty>
  local id=""
  if [ "$(env_value SIGNAL_BUILD_GUARD on)" = "off" ]; then
    log "Quick-Match-Schutz aus (SIGNAL_BUILD_GUARD=off): SIGNAL_BUILD_IDS wird geleert"
  elif [ -z "${1:-}" ]; then
    log "kein Web-Image: SIGNAL_BUILD_IDS wird geleert"
  else
    id="$(image_build_id "$1")"
    if [ -z "$id" ]; then
      log "Web-Image $1 traegt keine Build-ID (altes Image): SIGNAL_BUILD_IDS wird geleert"
    else
      log "SIGNAL_BUILD_IDS wird auf Build-ID $id gesetzt"
    fi
  fi
  set_env_value SIGNAL_BUILD_IDS "$id"
}

# Lehnt ein leeres Datenbank-Passwort und den Platzhalter aus deploy/.env.example ab (#1867). Gibt den Wert nie aus.
require_db_password() {
  case "$(env_value POSTGRES_PASSWORD "")" in
    ""|change-me) die "POSTGRES_PASSWORD in $ENV_FILE ist leer oder der Platzhalter aus deploy/.env.example; ein eigenes Passwort eintragen" ;;
  esac
}

container_of() { dc ps -q "$1" 2>/dev/null | head -n 1; }
image_name_of() { docker inspect -f '{{.Config.Image}}' "$1"; }
image_id_of() { docker inspect -f '{{.Image}}' "$1"; }

# --- Gesundheitspruefung ----------------------------------------------------
# API: `/healthz` antwortet 200 nur, wenn die Datenbank antwortet (siehe docs/deploy.md).
# Web: 200 auf `/`. Zusaetzlich muss Docker "healthy" melden.
http_code() { curl -s -o /dev/null -m 5 -w '%{http_code}' "$1" || true; }

service_healthy() {
  local svc="$1" cid status code
  cid="$(container_of "$svc")"
  [ -n "$cid" ] || return 1
  status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")"
  [ "$status" = "healthy" ] || return 1
  case "$svc" in
    api) code="$(http_code "http://127.0.0.1:$(env_value API_PORT 8093)/healthz")"; [ "$code" = "200" ] ;;
    web) code="$(http_code "http://127.0.0.1:$(env_value WEB_PORT 8092)/")"; [ "$code" = "200" ] ;;
  esac
}

wait_healthy() {
  local svc="$1" waited=0
  while ! service_healthy "$svc"; do
    if [ "$waited" -ge "$HEALTH_TIMEOUT" ]; then
      log "$svc nicht gesund nach ${HEALTH_TIMEOUT}s"
      return 1
    fi
    sleep 3; waited=$((waited + 3))
  done
  log "$svc gesund"
}

# --- Rollback-Images --------------------------------------------------------
latest_rollback_tag() { # <image-name>
  docker images --format '{{.Tag}}' "$1" | grep -E '^rollback-' | sort | tail -n 1 || true
}

prune_rollback_tags() { # <image-name>; entfernt nur Tags, nie das laufende Image
  local name="$1" tag
  docker images --format '{{.Tag}}' "$name" | grep -E '^rollback-' | sort -r | tail -n +"$((KEEP_ROLLBACK + 1))" |
    while read -r tag; do docker rmi "$name:$tag" >/dev/null 2>&1 || true; done
}

restore_service() { # <service> <image-name> <tag>
  local svc="$1" name="$2" tag="$3"
  log "setze $svc auf $name:$tag zurueck"
  docker tag "$name:$tag" "$name:latest"
  dc up -d --no-deps --no-build --force-recreate "$svc"
}

# --- Befehle ------------------------------------------------------------------
cmd_edge_diff() {
  [ -r "$EDGE_SNIPPET" ] || die "$EDGE_SNIPPET nicht lesbar (nur auf Eve ausfuehren)"
  if diff -u "$EDGE_SNIPPET" "$REPO/deploy/caddy/wobble-beach.fun.caddy"; then
    log "Edge-Snippet stimmt mit dem Repository ueberein"
  else
    die "Edge-Snippet weicht ab (Diff oben). Es wurde nichts geaendert."
  fi
}

cmd_rollback() {
  local svc cid name tag
  [ -r "$ENV_FILE" ] || die "$ENV_FILE fehlt"
  # Zuerst die Build-ID des Web-Images, auf das zurueckgerollt wird (vor dem Neuerstellen von `api`).
  cid="$(container_of web)"
  [ -n "$cid" ] || die "kein Container fuer web"
  name="$(image_name_of "$cid")"
  tag="$(latest_rollback_tag "$name")"
  [ -n "$tag" ] || die "kein Rollback-Image fuer $name"
  apply_build_ids "$name:$tag"
  for svc in "${SERVICES[@]}"; do
    cid="$(container_of "$svc")"
    [ -n "$cid" ] || die "kein Container fuer $svc"
    name="$(image_name_of "$cid")"
    tag="$(latest_rollback_tag "$name")"
    [ -n "$tag" ] || die "kein Rollback-Image fuer $name"
    restore_service "$svc" "$name" "$tag"
    wait_healthy "$svc" || die "$svc nach Rollback nicht gesund"
  done
  log "Rollback fertig. Bei Datenformat-Aenderungen docs/deploy.md beachten."
}

cmd_deploy() {
  local pull=1 rollback=1 migrate=1 arg
  for arg in "$@"; do
    case "$arg" in
      --no-pull) pull=0 ;;
      --no-rollback) rollback=0 ;;
      --no-migrate) migrate=0 ;;
      *) die "unbekannte Option: $arg" ;;
    esac
  done

  command -v docker >/dev/null || die "docker fehlt"
  [ -r "$ENV_FILE" ] || die "$ENV_FILE fehlt"
  require_db_password
  exec 9>"${TMPDIR:-/tmp}/wobble-beach-deploy.lock"
  flock -n 9 || die "ein anderes Deployment laeuft"

  # `db` muss laufen; das Skript startet und aendert es nie.
  [ -n "$(dc ps -q --status running db)" ] || die "Container db laeuft nicht"

  local stamp branch
  stamp="$(date -u +%Y%m%d-%H%M%S)"

  # Rollback-Ziele vor allen Aenderungen pruefen, auch vor Git-Tags/Pull und Image-Tags.
  # Eine fehlende zweite Image-ID darf kein teilweise vorbereitetes Deployment hinterlassen.
  local svc cid name image
  declare -A rollback_image=() rollback_name=() prev_name=()
  for svc in "${SERVICES[@]}"; do
    cid="$(container_of "$svc")"
    if [ -z "$cid" ]; then
      log "$svc: kein laufender Container, kein Rollback-Image"
      continue
    fi
    image="$(image_id_of "$cid")"
    if ! docker image inspect "$image" >/dev/null 2>&1; then
      log "$svc: kein Rollback-Image (laufendes Image $image nicht verfuegbar)"
      [ "$rollback" -eq 0 ] || die "$svc: Deployment ohne Rollback-Image abgebrochen (vorher von Hand gebaut? Das Skript baut selbst); bewusst --no-rollback verwenden"
      continue
    fi
    rollback_image[$svc]="$image"
    rollback_name[$svc]="$(image_name_of "$cid")"
  done

  # 1. Git: aktuellen Stand taggen, dann fast-forward. Kein Checkout, kein detached HEAD.
  cd "$REPO"
  branch="$(git symbolic-ref --short -q HEAD || true)"
  [ "$branch" = "main" ] || die "Repository steht auf '${branch:-detached HEAD}', erwartet main (git checkout main)"
  git tag "deploy-$stamp"
  log "Tag deploy-$stamp auf $(git rev-parse --short HEAD)"
  if [ "$pull" -eq 1 ]; then
    git fetch --quiet origin main
    git merge --ff-only --quiet origin/main
    log "Stand $(git rev-parse --short HEAD)"
  fi

  # 2. Laufende Images als Rollback-Ziel festhalten (Tag am Image, kein Rebuild noetig). Muss vor dem Build
  # geschehen: Mit dem containerd-Image-Store loescht ein Build, der :latest verschiebt, das laufende Image,
  # wenn es kein weiteres Tag traegt (docs/deploy.md, "Datenbank-Migrationen").
  for svc in "${SERVICES[@]}"; do
    [ -n "${rollback_image[$svc]:-}" ] || continue
    name="${rollback_name[$svc]}"
    docker tag "${rollback_image[$svc]}" "$name:rollback-$stamp"
    prev_name[$svc]="$name"
    log "$svc: Rollback-Image $name:rollback-$stamp"
  done

  # 3. Bauen. Scheitert der Build, laeuft noch alles unveraendert.
  # Version und Commit des gebauten Stands werden Image-Labels und die Version in /healthz (docs/deploy.md, Image-Labels).
  APP_VERSION="$(tr -d '[:space:]' < "$REPO/VERSION")" GIT_SHA="$(git rev-parse HEAD)" dc build "${SERVICES[@]}"

  # 3a. Dump und Migrationen im neuen api-Image, bevor ein Container neu erstellt wird. Scheitert der Schritt,
  # laufen die alten Container weiter und deploy/.env bleibt unveraendert. :latest zeigt wieder auf das laufende
  # Image, dann fallen die Rollback-Tags dieses Laufs weg: Sie zeigen auf die laufenden Images, und
  # `deploy.sh rollback` soll das Release davor erreichen. Erst :latest, dann das Tag entfernen, sonst loescht
  # der containerd-Image-Store das laufende Image und der naechste Lauf findet kein Rollback-Image.
  if [ "$migrate" -eq 1 ]; then
    local rc=0 step
    "$HERE/migrate.sh" || rc=$?
    if [ "$rc" -ne 0 ]; then
      if [ "$rc" -eq 3 ]; then step="Dump"; else step="Migration"; fi
      for svc in "${SERVICES[@]}"; do
        name="${prev_name[$svc]:-}"
        [ -n "$name" ] || continue
        { docker tag "$name:rollback-$stamp" "$name:latest" && docker rmi "$name:rollback-$stamp" >/dev/null; } ||
          log "WARNUNG: $svc: $name:rollback-$stamp nicht aufgeraeumt"
      done
      die "$step fehlgeschlagen (migrate.sh Code $rc); alte Container laufen weiter (Ausgabe von migrate.sh oben)"
    fi
  else
    log "Migration uebersprungen (--no-migrate)"
  fi

  # 3b. Quick-Match-Liste auf die Build-ID des neuen Clients stellen, bevor `api` neu erstellt wird.
  local web_image
  web_image="$(dc config --images 2>/dev/null | grep -E -- '-web(:|$)' | head -n 1 || true)"
  [ -n "$web_image" ] || die "Name des Web-Images nicht ermittelbar"
  apply_build_ids "$web_image"

  # 4. Neu erstellen und pruefen, API vor Web.
  local recreated=() failed=""
  for svc in "${SERVICES[@]}"; do
    recreated+=("$svc")
    dc up -d --no-deps --no-build "$svc" || { failed="$svc"; break; }
    wait_healthy "$svc" || { failed="$svc"; break; }
  done

  if [ -z "$failed" ]; then
    for svc in "${SERVICES[@]}"; do
      [ -n "${prev_name[$svc]:-}" ] && prune_rollback_tags "${prev_name[$svc]}"
    done
    # Nur Wobble baut auf Eve: alter Build-Cache darf hostweit weg. Images dagegen
    # auf den Compose-Projektnamen beschraenken; getaggte Images bleiben erhalten.
    docker builder prune -f --filter until=168h || log "WARNUNG: Build-Cache nicht bereinigt"
    docker image prune -f --filter label=com.docker.compose.project=wobble-beach || log "WARNUNG: Wobble-Images nicht bereinigt"
    log "Deployment fertig (Tag deploy-$stamp)"
    return 0
  fi

  log "$failed fehlgeschlagen"
  if [ "$rollback" -eq 0 ]; then
    die "Rollback uebersprungen (--no-rollback)"
  fi
  # Die Quick-Match-Liste folgt dem Client, auf den zurueckgerollt wird.
  if [ -n "${prev_name[web]:-}" ]; then apply_build_ids "${prev_name[web]}:rollback-$stamp"; else apply_build_ids ""; fi
  # Rueckwaerts: zuerst das zuletzt neu erstellte Teil.
  local i
  for ((i = ${#recreated[@]} - 1; i >= 0; i--)); do
    svc="${recreated[$i]}"
    if [ -n "${prev_name[$svc]:-}" ]; then
      restore_service "$svc" "${prev_name[$svc]}" "rollback-$stamp" || log "Rollback von $svc fehlgeschlagen"
      wait_healthy "$svc" || log "$svc nach Rollback nicht gesund, manuell pruefen"
    fi
  done
  die "Deployment zurueckgerollt auf Stand deploy-$stamp; angewendete Migrationen bleiben in der Datenbank. Ursache in 'docker compose logs $failed' suchen"
}

# Sourcebar fuer Tests (tests/unit/deploy); nur beim direkten Aufruf laufen die Befehle.
if [ "${BASH_SOURCE[0]}" != "$0" ]; then return 0; fi

case "${1:-deploy}" in
  deploy) shift || true; cmd_deploy "$@" ;;
  rollback) cmd_rollback ;;
  edge-diff) cmd_edge_diff ;;
  --no-pull|--no-rollback|--no-migrate) cmd_deploy "$@" ;;
  *) die "Verwendung: deploy.sh [deploy] [--no-pull] [--no-rollback] [--no-migrate] | rollback | edge-diff" ;;
esac
