#!/usr/bin/env bash
# Scripted deployment for Eve (see docs/deploy.md, "Scripted deployment").
#
#   deploy/deploy.sh [deploy] [--no-pull] [--no-rollback] [--no-migrate]
#   deploy/deploy.sh rollback
#   deploy/deploy.sh edge-diff
#
# Runs on the host, never in CI. Touches only the `api` and `web` containers
# (`--no-deps`): neither `db`, the deletion-journal volume nor Caddy. Prints neither
# environment values nor expanded Compose configuration.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
COMPOSE_FILE="$HERE/docker-compose.yml"
ENV_FILE="${ENV_FILE:-$HERE/.env}"
EDGE_SNIPPET="${EDGE_SNIPPET:-/etc/caddy/wobble-beach.fun.caddy}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"
KEEP_ROLLBACK="${KEEP_ROLLBACK:-1}"
# Backups of deploy/.env live outside the checkout (otherwise `git status` is dirty).
ENV_BACKUP_DIR="${ENV_BACKUP_DIR:-$(dirname "$REPO")/backups}"
KEEP_ENV_BACKUPS="${KEEP_ENV_BACKUPS:-1}"
SERVICES=(api web)   # Order: API first (see docs/deploy.md)

dc() { docker compose -f "$COMPOSE_FILE" "$@"; }
log() { printf '[deploy] %s\n' "$*"; }
die() { printf '[deploy] ERROR: %s\n' "$*" >&2; exit 1; }

# Reads exactly one key from deploy/.env without sourcing or printing the file.
env_value() {
  local key="$1" default="$2" line=""
  if [ -r "$ENV_FILE" ]; then
    line="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)"
  fi
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  printf '%s' "${line:-$default}"
}

# Sets exactly one key in deploy/.env. Prints no values, keeps mode 600, first makes a backup
# (mode 600) under $ENV_BACKUP_DIR, then replaces the file atomically (write a sibling file, then mv).
set_env_value() { # <key> <value>
  local key="$1" value="$2" tmp bak
  [ -r "$ENV_FILE" ] || die "$ENV_FILE is missing"
  if [ -n "$(grep -E "^${key}=" "$ENV_FILE" || true)" ] && [ "$(env_value "$key" "")" = "$value" ]; then
    return 0   # unchanged: no writes, no new backup
  fi
  ( umask 077
    mkdir -p "$ENV_BACKUP_DIR"
    chmod 700 "$ENV_BACKUP_DIR" 2>/dev/null || true
    bak="$ENV_BACKUP_DIR/env-$(date -u +%Y%m%d-%H%M%S)-$$"
    cp "$ENV_FILE" "$bak"
    # The glob matches at least the backup just created.
    printf '%s\n' "$ENV_BACKUP_DIR"/env-* | sort -r | tail -n +"$((KEEP_ENV_BACKUPS + 1))" |
      while read -r old; do rm -f "$old"; done
    tmp="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
    { grep -vE "^${key}=" "$ENV_FILE" || true; printf '%s=%s\n' "$key" "$value"; } > "$tmp"
    chmod 600 "$tmp"
    mv "$tmp" "$ENV_FILE" )
}

# Client build ID in a web image (file /etc/wobble-build-id, see deploy/Dockerfile.web).
# Empty output: image without the file (older than this feature) or invalid content.
image_build_id() { # <image-ref>
  local id
  id="$(docker run --rm --pull=never --network none --entrypoint cat "$1" /etc/wobble-build-id 2>/dev/null | tr -d '[:space:]' || true)"
  if printf '%s' "$id" | grep -qE '^[0-9a-f]{12}$'; then printf '%s' "$id"; fi
}

# Sets SIGNAL_BUILD_IDS to the given web image's build ID (only this one ID). Applies at the next
# recreate of `api`, including later manual `docker compose up`, because the value is in deploy/.env.
# Without an ID (old image) or with SIGNAL_BUILD_GUARD=off, clears the list (= any well-formed ID is valid).
apply_build_ids() { # <web-image-ref or empty>
  local id=""
  if [ "$(env_value SIGNAL_BUILD_GUARD on)" = "off" ]; then
    log "quick-match guard off (SIGNAL_BUILD_GUARD=off): clearing SIGNAL_BUILD_IDS"
  elif [ -z "${1:-}" ]; then
    log "no web image: clearing SIGNAL_BUILD_IDS"
  else
    id="$(image_build_id "$1")"
    if [ -z "$id" ]; then
      log "web image $1 has no build ID (old image): clearing SIGNAL_BUILD_IDS"
    else
      log "setting SIGNAL_BUILD_IDS to build ID $id"
    fi
  fi
  set_env_value SIGNAL_BUILD_IDS "$id"
}

# Rejects an empty database password and the placeholder from deploy/.env.example (#1867). Never prints the value.
require_db_password() {
  case "$(env_value POSTGRES_PASSWORD "")" in
    ""|change-me) die "POSTGRES_PASSWORD in $ENV_FILE is empty or the placeholder from deploy/.env.example; set your own password" ;;
  esac
}

container_of() { dc ps -q "$1" 2>/dev/null | head -n 1; }
image_name_of() { docker inspect -f '{{.Config.Image}}' "$1"; }
image_id_of() { docker inspect -f '{{.Image}}' "$1"; }

# --- Health check ------------------------------------------------------------
# API: `/healthz` answers 200 only when the database responds (see docs/deploy.md).
# Web: 200 on `/`. Docker must also report "healthy".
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
      log "$svc not healthy after ${HEALTH_TIMEOUT}s"
      return 1
    fi
    sleep 3; waited=$((waited + 3))
  done
  log "$svc healthy"
}

# A restart of the API ends every running tournament between devices (docs/deploy.md). A warning only: the deployment goes on.
warn_tournaments() {
  local n
  n="$(curl -s -m 5 "http://127.0.0.1:$(env_value API_PORT 8093)/healthz" | sed -nE 's/.*"tournaments":([0-9]+).*/\1/p' || true)"
  if [ -n "$n" ]; then log "WARNING: $n running tournament(s) end when the API restarts"; fi
}

# --- Rollback images ---------------------------------------------------------
latest_rollback_tag() { # <image-name>
  docker images --format '{{.Tag}}' "$1" | grep -E '^rollback-' | sort | tail -n 1 || true
}

prune_rollback_tags() { # <image-name>; removes only tags, never the running image
  local name="$1" tag
  docker images --format '{{.Tag}}' "$name" | grep -E '^rollback-' | sort -r | tail -n +"$((KEEP_ROLLBACK + 1))" |
    while read -r tag; do docker rmi "$name:$tag" >/dev/null 2>&1 || true; done
}

restore_service() { # <service> <image-name> <tag>
  local svc="$1" name="$2" tag="$3"
  log "resetting $svc to $name:$tag"
  docker tag "$name:$tag" "$name:latest"
  dc up -d --no-deps --no-build --force-recreate "$svc"
}

# --- Commands ----------------------------------------------------------------
cmd_edge_diff() {
  [ -r "$EDGE_SNIPPET" ] || die "$EDGE_SNIPPET is not readable (run on Eve only)"
  if diff -u "$EDGE_SNIPPET" "$REPO/deploy/caddy/wobble-beach.fun.caddy"; then
    log "edge snippet matches the repository"
  else
    die "edge snippet differs (diff above). Nothing was changed."
  fi
}

cmd_rollback() {
  local svc cid name tag
  [ -r "$ENV_FILE" ] || die "$ENV_FILE is missing"
  warn_tournaments
  # First the build ID of the web image being rolled back to (before recreating `api`).
  cid="$(container_of web)"
  [ -n "$cid" ] || die "no container for web"
  name="$(image_name_of "$cid")"
  tag="$(latest_rollback_tag "$name")"
  [ -n "$tag" ] || die "no rollback image for $name"
  apply_build_ids "$name:$tag"
  for svc in "${SERVICES[@]}"; do
    cid="$(container_of "$svc")"
    [ -n "$cid" ] || die "no container for $svc"
    name="$(image_name_of "$cid")"
    tag="$(latest_rollback_tag "$name")"
    [ -n "$tag" ] || die "no rollback image for $name"
    restore_service "$svc" "$name" "$tag"
    wait_healthy "$svc" || die "$svc not healthy after rollback"
  done
  log "Rollback done. For data format changes, see docs/deploy.md."
}

cmd_deploy() {
  local pull=1 rollback=1 migrate=1 arg
  for arg in "$@"; do
    case "$arg" in
      --no-pull) pull=0 ;;
      --no-rollback) rollback=0 ;;
      --no-migrate) migrate=0 ;;
      *) die "unknown option: $arg" ;;
    esac
  done

  command -v docker >/dev/null || die "docker is missing"
  [ -r "$ENV_FILE" ] || die "$ENV_FILE is missing"
  require_db_password
  exec 9>"${TMPDIR:-/tmp}/wobble-beach-deploy.lock"
  flock -n 9 || die "another deployment is running"

  # `db` must be running; the script never starts or changes it.
  [ -n "$(dc ps -q --status running db)" ] || die "container db is not running"
  warn_tournaments

  local stamp branch
  stamp="$(date -u +%Y%m%d-%H%M%S)"

  # Check rollback targets before any changes, including Git tags/pull and image tags.
  # A missing second image ID must not leave a partially prepared deployment.
  local svc cid name image
  declare -A rollback_image=() rollback_name=() prev_name=()
  for svc in "${SERVICES[@]}"; do
    cid="$(container_of "$svc")"
    if [ -z "$cid" ]; then
      log "$svc: no running container, no rollback image"
      continue
    fi
    image="$(image_id_of "$cid")"
    if ! docker image inspect "$image" >/dev/null 2>&1; then
      log "$svc: no rollback image (running image $image not available)"
      [ "$rollback" -eq 0 ] || die "$svc: deployment without rollback image aborted (built by hand before? The script builds itself); use --no-rollback on purpose"
      continue
    fi
    rollback_image[$svc]="$image"
    rollback_name[$svc]="$(image_name_of "$cid")"
  done

  # 1. Git: tag the current state, then fast-forward. No checkout, no detached HEAD.
  cd "$REPO"
  branch="$(git symbolic-ref --short -q HEAD || true)"
  [ "$branch" = "main" ] || die "repository is on '${branch:-detached HEAD}', expected main (git checkout main)"
  git tag "deploy-$stamp"
  log "tag deploy-$stamp on $(git rev-parse --short HEAD)"
  if [ "$pull" -eq 1 ]; then
    git fetch --quiet origin main
    git merge --ff-only --quiet origin/main
    log "now at $(git rev-parse --short HEAD)"
  fi

  # 2. Keep running images as rollback targets (tag the image, no rebuild needed). Must precede the build:
  # with the containerd image store, a build that moves :latest deletes the running image
  # unless it has another tag (docs/deploy.md, "Database migrations").
  for svc in "${SERVICES[@]}"; do
    [ -n "${rollback_image[$svc]:-}" ] || continue
    name="${rollback_name[$svc]}"
    docker tag "${rollback_image[$svc]}" "$name:rollback-$stamp"
    prev_name[$svc]="$name"
    log "$svc: rollback image $name:rollback-$stamp"
  done

  # 3. Build. If it fails, everything still runs unchanged.
  # The built version and commit become image labels and the version in /healthz (docs/deploy.md, "Image labels").
  APP_VERSION="$(tr -d '[:space:]' < "$REPO/VERSION")" GIT_SHA="$(git rev-parse HEAD)" dc build "${SERVICES[@]}"

  # 3a. Dump and migrate in the new api image before recreating any container. If this fails,
  # the old containers keep running and deploy/.env stays unchanged. :latest points back to the running
  # image, then this run's rollback tags are removed: they point to the running images, and
  # `deploy.sh rollback` should reach the previous release. Restore :latest before removing the tag, or
  # the containerd image store deletes the running image and the next run finds no rollback image.
  if [ "$migrate" -eq 1 ]; then
    local rc=0 step
    "$HERE/migrate.sh" || rc=$?
    if [ "$rc" -ne 0 ]; then
      if [ "$rc" -eq 3 ]; then step="dump"; else step="migration"; fi
      for svc in "${SERVICES[@]}"; do
        name="${prev_name[$svc]:-}"
        [ -n "$name" ] || continue
        { docker tag "$name:rollback-$stamp" "$name:latest" && docker rmi "$name:rollback-$stamp" >/dev/null; } ||
          log "WARNING: $svc: $name:rollback-$stamp not cleaned up"
      done
      die "$step failed (migrate.sh code $rc); old containers keep running (migrate.sh output above)"
    fi
  else
    log "migration skipped (--no-migrate)"
  fi

  # 3b. Set the quick-match list to the new client's build ID before recreating `api`.
  local web_image
  web_image="$(dc config --images 2>/dev/null | grep -E -- '-web(:|$)' | head -n 1 || true)"
  [ -n "$web_image" ] || die "cannot determine the web image name"
  apply_build_ids "$web_image"

  # 4. Recreate and check, API before web.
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
    # Only Wobble builds on Eve: old build cache may be removed host-wide. Restrict images
    # to the Compose project name; tagged images stay.
    docker builder prune -f --keep-storage 4GB || log "WARNING: build cache not pruned"
    docker image prune -f --filter label=com.docker.compose.project=wobble-beach || log "WARNING: Wobble images not pruned"
    log "deployment done (tag deploy-$stamp)"
    return 0
  fi

  log "$failed failed"
  if [ "$rollback" -eq 0 ]; then
    die "rollback skipped (--no-rollback)"
  fi
  # The quick-match list follows the client being rolled back to.
  if [ -n "${prev_name[web]:-}" ]; then apply_build_ids "${prev_name[web]}:rollback-$stamp"; else apply_build_ids ""; fi
  # Reverse order: the last recreated service first.
  local i
  for ((i = ${#recreated[@]} - 1; i >= 0; i--)); do
    svc="${recreated[$i]}"
    if [ -n "${prev_name[$svc]:-}" ]; then
      restore_service "$svc" "${prev_name[$svc]}" "rollback-$stamp" || log "rollback of $svc failed"
      wait_healthy "$svc" || log "$svc not healthy after rollback, check by hand"
    fi
  done
  die "deployment rolled back to deploy-$stamp; applied migrations stay in the database. Find the cause in 'docker compose logs $failed'"
}

# Sourceable for tests (tests/unit/deploy); commands run only on direct invocation.
if [ "${BASH_SOURCE[0]}" != "$0" ]; then return 0; fi

case "${1:-deploy}" in
  deploy) shift || true; cmd_deploy "$@" ;;
  rollback) cmd_rollback ;;
  edge-diff) cmd_edge_diff ;;
  --no-pull|--no-rollback|--no-migrate) cmd_deploy "$@" ;;
  *) die "usage: deploy.sh [deploy] [--no-pull] [--no-rollback] [--no-migrate] | rollback | edge-diff" ;;
esac
