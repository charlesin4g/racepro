#!/usr/bin/env bash
# RacePro unified release deployment ("快速部署" / 正式发布统一入口).
# Fetches the latest origin/main, builds that exact tree on home-rocky with a
# release version v<VERSION>-<YYYYMMDD>-<4-char-commit>, synchronizes the
# database schema, replaces racepro-web-1, then runs health and acceptance
# checks. No release commit or manual confirmation is required.
set -euo pipefail

SSH_HOST="${RACEPRO_TEST_SSH_HOST:-127.0.0.1}"
SSH_PORT="${RACEPRO_TEST_SSH_PORT:-6000}"
SSH_USER="${RACEPRO_TEST_SSH_USER:-root}"
REMOTE_ROOT="${RACEPRO_TEST_REMOTE_ROOT:-/data1/docker/racepro}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE_DIR="$REMOTE_ROOT/staging-dev"
BASE_ENV="${RACEPRO_TEST_BASE_ENV:-$REMOTE_ROOT/deployments/prod-20261222-my-races-fix-b/.env}"
CONTAINER=racepro-web-1
PUBLIC_HOST="${RACEPRO_TEST_PUBLIC_HOST:-www.racepro.run}"

usage() {
  cat <<'EOF'
Usage: scripts/deploy.sh [command] [options]

Commands:
  deploy             Fetch origin/main, build it, sync the database, replace
                     racepro-web-1 and run health/acceptance checks (default)
  status             Show remote container, image, health and status.json

Options:
  --dry-run          Print the generated remote deployment script without running it
  -h, --help         Show this help

Examples:
  scripts/deploy.sh
  scripts/deploy.sh --dry-run
  scripts/deploy.sh status

scripts/deploy-test.sh is kept as a backward-compatible alias for scripts/deploy.sh.

Each deployment fetches origin/main and builds that tree (local worktree changes
are not included). The release version is v<base>-<YYYYMMDD>-<4-char-sha>, for
example v0.1.18-20261229-abcd. <base> is the larger of origin/main's VERSION and
the previous release's base version. When origin/main's VERSION raises the
major or minor version over the previous release's base version, <base> is
VERSION itself with no feat patch accumulation; otherwise one patch is added
per feat commit since the previous release recorded in remote
staging-dev/last-release.json (merge commits are ignored; breaking feat commits
still only add a patch). Without a last release record or when the comparison
fails, <base> falls back without bumping and the reason is written to the
deployment log. status.json is written with
that version and the full source SHA. Database migrations are
checked and applied in place from backend/*.sql. The database must already
contain the base tables (users, races and race_groups) and the legacy
public.ai_import_keys table required by editor-details.sql. Builds use Node.js
24+ from <remote-root>/tools/node24 (override with RACEPRO_BUILD_NODE_BIN), and
the timestamped deployment log is saved under the remote deployment directory.

Release notes are generated locally by scripts/generate-releases.mjs from git
history, remote staging-dev/last-release.json and remote
staging-dev/release-history.json, embedded into the build as
frontend/dist/assets and recorded back to staging-dev/release-history.json
after a successful deployment. No commit is created by deployment.
EOF
}

command_name=deploy
dry_run=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    deploy|status) command_name="$1"; shift ;;
    --dry-run) dry_run=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

ssh_cmd() {
  ssh -o BatchMode=yes -o ConnectTimeout=10 -p "$SSH_PORT" "$SSH_USER@$SSH_HOST" "$@"
}

# Return 0 when the X.Y.Z version $1 is numerically greater than $2.
semver_gt() {
  local IFS=.
  local a1 a2 a3 b1 b2 b3
  read -r a1 a2 a3 <<< "$1"
  read -r b1 b2 b3 <<< "$2"
  if (( 10#$a1 != 10#$b1 )); then
    (( 10#$a1 > 10#$b1 ))
  elif (( 10#$a2 != 10#$b2 )); then
    (( 10#$a2 > 10#$b2 ))
  else
    (( 10#$a3 > 10#$b3 ))
  fi
}

source_sha=""
release_version=""
version_note=""
release_from_sha=""
release_notes_note=""
releases_json_b64=""
release_history_json_b64=""
if [[ "$command_name" == deploy ]]; then
  if [[ $dry_run != 1 ]]; then
    git -C "$REPO_ROOT" fetch origin main
    source_sha="$(git -C "$REPO_ROOT" rev-parse --verify 'FETCH_HEAD^{commit}')"
  else
    if ! source_sha="$(git -C "$REPO_ROOT" rev-parse --verify 'refs/remotes/origin/main^{commit}' 2>/dev/null)"; then
      source_sha="$(git -C "$REPO_ROOT" rev-parse --verify 'origin/main^{commit}' 2>/dev/null)" || {
        echo "Cannot resolve origin/main; run git fetch origin main first." >&2
        exit 1
      }
    fi
  fi
  if [[ ! "$source_sha" =~ ^[a-f0-9]{40}$ ]]; then
    echo "Invalid origin/main commit: $source_sha" >&2
    exit 1
  fi
  repo_version="$(git -C "$REPO_ROOT" show "$source_sha:VERSION" | tr -d '\r\n')"
  if [[ ! "$repo_version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
    echo "Invalid VERSION in origin/main: $repo_version" >&2
    exit 1
  fi
  release_date="${RACEPRO_RELEASE_DATE:-$(date +%Y%m%d)}"
  if [[ ! "$release_date" =~ ^[0-9]{8}$ ]]; then
    echo "Invalid release date (expected YYYYMMDD): $release_date" >&2
    exit 1
  fi

  # Base version: use the larger of origin/main's VERSION and the previous
  # release's base version. A major/minor bump in origin/main's VERSION over
  # the previous release's base version is adopted as-is without adding feat
  # patches; otherwise add one patch per feat commit since that release. Any
  # missing or unusable last-release record falls back to no bump.
  base_version="$repo_version"
  last_release_json=""
  release_history_json="${RACEPRO_RELEASE_HISTORY_JSON:-}"
  need_remote_last_release=0
  need_remote_history=0
  if [[ $dry_run != 1 ]]; then
    if [[ -z "${RACEPRO_LAST_RELEASE_JSON:-}" ]]; then
      need_remote_last_release=1
    fi
    if [[ -z "${RACEPRO_RELEASE_HISTORY_JSON:-}" ]]; then
      need_remote_history=1
    fi
  fi
  remote_last_release_json=""
  remote_release_history_json=""
  if (( need_remote_last_release == 1 || need_remote_history == 1 )); then
    # The begin/end markers are printed only after the SSH connection succeeds,
    # so a failed, malformed or truncated metadata read aborts instead of looking
    # like an empty remote history (which would overwrite release-history.json
    # later). RACEPRO_LAST_RELEASE_JSON only overrides last-release.json and
    # never skips reading the remote release-history.json.
    if ! remote_meta="$(ssh_cmd "printf 'RACEPRO_META_BEGIN\n'; cat '$REMOTE_DIR/release-history.json' 2>/dev/null || true; printf '\nRACEPRO_META_SEPARATOR\n'; cat '$REMOTE_DIR/last-release.json' 2>/dev/null || true; printf '\nRACEPRO_META_END\n'" < /dev/null)"; then
      echo "Failed to read remote release metadata (release-history.json/last-release.json) over SSH; aborting deploy before any remote changes." >&2
      exit 1
    fi
    if ! grep -qx 'RACEPRO_META_BEGIN' <<< "$remote_meta"; then
      echo "Malformed remote release metadata response (missing begin marker); aborting deploy before any remote changes." >&2
      exit 1
    fi
    if ! grep -qx 'RACEPRO_META_END' <<< "$remote_meta"; then
      echo "Truncated remote release metadata response (missing end marker); aborting deploy before any remote changes." >&2
      exit 1
    fi
    meta_body="$(printf '%s\n' "$remote_meta" | awk '/^RACEPRO_META_BEGIN$/ { inside = 1; next } /^RACEPRO_META_END$/ { inside = 0; next } inside { print }')"
    if ! grep -qx 'RACEPRO_META_SEPARATOR' <<< "$meta_body"; then
      echo "Malformed remote release metadata response (missing separator); aborting deploy before any remote changes." >&2
      exit 1
    fi
    remote_release_history_json="$(printf '%s\n' "$meta_body" | awk '/^RACEPRO_META_SEPARATOR$/ { seen = 1 } !seen { print }')"
    remote_last_release_json="$(printf '%s\n' "$meta_body" | awk 'seen { print } /^RACEPRO_META_SEPARATOR$/ { seen = 1 }')"
  fi
  if (( need_remote_last_release == 1 )); then
    last_release_json="$remote_last_release_json"
  elif [[ -n "${RACEPRO_LAST_RELEASE_JSON:-}" ]]; then
    last_release_json="${RACEPRO_LAST_RELEASE_JSON}"
  fi
  if (( need_remote_history == 1 )); then
    release_history_json="$remote_release_history_json"
  fi
  last_release_json="$(printf '%s' "$last_release_json" | tr -d '\r\n')"
  if [[ -z "$last_release_json" ]]; then
    if [[ $dry_run == 1 ]]; then
      version_note="no bump: dry-run did not read remote last-release.json; base ${base_version} from VERSION"
    else
      version_note="no bump: no last-release.json record; base ${base_version} from VERSION"
    fi
  else
    last_release_version="$(printf '%s' "$last_release_json" | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    last_release_sha="$(printf '%s' "$last_release_json" | sed -n 's/.*"sha"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    last_version_re='^v?[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9._-]+)?$'
    last_sha_re='^[0-9a-f]{40}$'
    if [[ ! "$last_release_version" =~ $last_version_re ]]; then
      version_note="no bump: last-release.json has an invalid version; base ${base_version} from VERSION"
    else
      last_release_base="${last_release_version#v}"
      last_release_base="${last_release_base%%-*}"
      if semver_gt "$last_release_base" "$base_version"; then
        base_version="$last_release_base"
      fi
      base_floor="max(last release ${last_release_base}, VERSION ${repo_version})"
      if [[ ! "$last_release_sha" =~ $last_sha_re ]]; then
        version_note="no bump: last-release.json has an invalid sha; base ${base_version} = ${base_floor}"
      elif ! git -C "$REPO_ROOT" cat-file -e "${last_release_sha}^{commit}" 2>/dev/null; then
        version_note="no bump: last release commit ${last_release_sha} is not in local history; base ${base_version} = ${base_floor}"
      elif ! git -C "$REPO_ROOT" merge-base --is-ancestor "$last_release_sha" "$source_sha" 2>/dev/null; then
        version_note="no bump: last release commit ${last_release_sha} is not an ancestor of origin/main; base ${base_version} = ${base_floor}"
      else
        release_from_sha="$last_release_sha"
        feat_count="$(git -C "$REPO_ROOT" log --no-merges --format='%s' "${last_release_sha}..${source_sha}" | grep -ciE '^feat(\([^)]*\))?!?:' || true)"
        if [[ ! "$feat_count" =~ ^[0-9]+$ ]]; then
          feat_count=0
        fi
        # A manual major/minor bump in origin/main's VERSION supersedes the
        # per-feat patch accumulation so e.g. VERSION 0.2.1 stays 0.2.1 rather
        # than becoming 0.2.10. Patch-level VERSION bumps keep the old rule.
        IFS=. read -r repo_major repo_minor repo_patch <<< "$repo_version"
        IFS=. read -r last_major last_minor last_patch <<< "$last_release_base"
        if (( 10#$repo_major > 10#$last_major )) || (( 10#$repo_major == 10#$last_major && 10#$repo_minor > 10#$last_minor )); then
          base_version="$repo_version"
          version_note="manual base bump: VERSION ${repo_version} supersedes ${feat_count} feat commit(s) since ${last_release_sha:0:7} (${last_release_version})"
        elif (( feat_count > 0 )); then
          base_before_bump="$base_version"
          IFS=. read -r base_major base_minor base_patch <<< "$base_version"
          base_version="${base_major}.${base_minor}.$(( 10#$base_patch + feat_count ))"
          version_note="bump: ${feat_count} feat commit(s) since ${last_release_sha:0:7} (${last_release_version}); ${base_before_bump} -> ${base_version}"
        else
          version_note="no bump: 0 feat commits since ${last_release_sha:0:7} (${last_release_version}); base ${base_version} = ${base_floor}"
        fi
      fi
    fi
  fi
  release_version="v${base_version}-${release_date}-${source_sha:0:4}"

  # Generate the release notes timeline locally. The remote build tree is a
  # git archive without .git, so only the generated JSON is shipped to it.
  generate_releases_script="$REPO_ROOT/scripts/generate-releases.mjs"
  if [[ ! -f "$generate_releases_script" ]]; then
    release_notes_note="skipped: scripts/generate-releases.mjs not found; bundled releases.json kept"
  else
    if ! command -v node >/dev/null 2>&1; then
      echo "Release notes generation requires local Node.js (node not found in PATH)." >&2
      exit 1
    fi
    gen_dir="$(mktemp -d -t racepro-release-notes.XXXXXX)"
    gen_args=(--publish --repo "$REPO_ROOT" --version "$release_version" --source-sha "$source_sha" --out "$gen_dir/releases.json" --history-out "$gen_dir/release-history.json")
    if [[ -n "$release_history_json" ]]; then
      printf '%s\n' "$release_history_json" > "$gen_dir/history-in.json"
      gen_args+=(--history "$gen_dir/history-in.json")
    fi
    if [[ -n "$release_from_sha" ]]; then
      gen_args+=(--last-sha "$release_from_sha")
    fi
    if ! release_notes_summary="$(node "$generate_releases_script" "${gen_args[@]}")"; then
      rm -rf "$gen_dir"
      echo "Release notes generation failed; aborting deploy before any remote changes." >&2
      exit 1
    fi
    release_notes_summary="$(printf '%s' "$release_notes_summary" | tr -d '\r\n')"
    if [[ $dry_run == 1 ]]; then
      release_notes_note="dry-run preview: $release_notes_summary"
    else
      release_notes_note="$release_notes_summary"
      releases_json_b64="$(node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1]).toString("base64"))' "$gen_dir/releases.json")"
      release_history_json_b64="$(node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1]).toString("base64"))' "$gen_dir/release-history.json")"
    fi
    rm -rf "$gen_dir"
  fi
fi

# Single-quote a value so it can be embedded safely in the generated remote script.
sh_quote() {
  local value="${1-}"
  value=${value//\'/\'\\\'\'}
  printf "'%s'" "$value"
}

remote_header="$(
  printf 'ROOT=%s\n' "$(sh_quote "$REMOTE_ROOT")"
  printf 'DIR=%s\n' "$(sh_quote "$REMOTE_DIR")"
  printf 'BASE_ENV=%s\n' "$(sh_quote "$BASE_ENV")"
  printf 'CONTAINER=%s\n' "$(sh_quote "$CONTAINER")"
  printf 'PUBLIC_HOST=%s\n' "$(sh_quote "$PUBLIC_HOST")"
  printf 'CMD=%s\n' "$(sh_quote "$command_name")"
  printf 'SOURCE_SHA=%s\n' "$(sh_quote "$source_sha")"
  printf 'RELEASE_VERSION=%s\n' "$(sh_quote "$release_version")"
  printf 'VERSION_NOTE=%s\n' "$(sh_quote "$version_note")"
  printf 'RELEASE_NOTES_NOTE=%s\n' "$(sh_quote "$release_notes_note")"
  printf 'RELEASES_JSON_B64=%s\n' "$(sh_quote "$releases_json_b64")"
  printf 'RELEASE_HISTORY_JSON_B64=%s\n' "$(sh_quote "$release_history_json_b64")"
)"

remote_body=$(cat <<'REMOTE_EOF'
set -euo pipefail
mkdir -p "$DIR"

if [[ "$CMD" == status ]]; then
  docker inspect "$CONTAINER" --format '{{.Config.Image}} {{.State.Health.Status}}'
  test -f "$DIR/.env" && grep -E '^(VERSION|PUBLIC_HOST|SERVER_BIND_IP|WEB_PORT|RACEPRO_DB_NAME)=' "$DIR/.env" || true
  STATUS_HOST=$(grep '^PUBLIC_HOST=' "$DIR/.env" 2>/dev/null | cut -d= -f2- || true)
  test "$STATUS_HOST" = "$PUBLIC_HOST"
  curl -fsS "https://$PUBLIC_HOST/status.json" || true
  printf '\n'
  exit 0
fi

if [[ "$CMD" != deploy ]]; then
  echo "Unsupported command: $CMD" >&2
  exit 2
fi

LOCK_DIR="$DIR/.deploy.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  echo "Another deployment is already running (lock directory $LOCK_DIR exists); refusing concurrent deploy." >&2
  exit 1
fi
cleanup_frontend_env() {
  [[ -n "${BUILD_ENV_FILE:-}" ]] && rm -f "$BUILD_ENV_FILE"
  [[ -n "${OVERRIDE_ENV_FILE:-}" ]] && rm -f "$OVERRIDE_ENV_FILE"
  return 0
}
cleanup_deploy_lock() { rmdir "$LOCK_DIR" 2>/dev/null || true; }
trap 'cleanup_frontend_env; cleanup_deploy_lock' EXIT

DEPLOY_STARTED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
LOG_FILE="$DIR/deploy-${RELEASE_VERSION}.log"
: > "$LOG_FILE"
log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}
exec > >(tee -a "$LOG_FILE") 2>&1
trap 'code=$?; if (( code != 0 )); then log "ERROR: deployment failed (exit $code) near line $LINENO"; fi' ERR

SECRETS_DIR="$DIR/secrets"
DEPLOY_ENV_FILE="${RACEPRO_DEPLOY_ENV_FILE:-$ROOT/secrets/deploy.env}"
OVERRIDE_ENV_FILE="$SECRETS_DIR/deploy-override.env"
BUILD_ENV_FILE="$SECRETS_DIR/frontend-build.env"

test -f "$BASE_ENV"
BASE_DIR=$(dirname "$BASE_ENV")
test -f "$BASE_DIR/compose.yaml"
test -d "$DIR/source"
SRC="$DIR/source"

log "Deploy start version=$RELEASE_VERSION sha=$SOURCE_SHA startedAt=$DEPLOY_STARTED_AT"
log "Version selection: $VERSION_NOTE"
log "Release notes: $RELEASE_NOTES_NOTE"
log "Log file: $LOG_FILE"

BUILD_NODE_BIN="${RACEPRO_BUILD_NODE_BIN:-$ROOT/tools/node24/bin/node}"
if [[ ! -x "$BUILD_NODE_BIN" ]]; then
  BUILD_NODE_BIN="$(command -v node || true)"
fi
if [[ -z "$BUILD_NODE_BIN" || ! -x "$BUILD_NODE_BIN" ]]; then
  log "ERROR: Node.js build toolchain not found. Install Node.js >=24 under $ROOT/tools/node24 or set RACEPRO_BUILD_NODE_BIN." >&2
  exit 1
fi
NODE_VERSION_RAW=$("$BUILD_NODE_BIN" -v)
NODE_MAJOR=${NODE_VERSION_RAW#v}
NODE_MAJOR=${NODE_MAJOR%%.*}
if [[ ! "$NODE_MAJOR" =~ ^[0-9]+$ ]] || (( NODE_MAJOR < 24 )); then
  log "ERROR: Build requires Node.js >=24 (found $NODE_VERSION_RAW at $BUILD_NODE_BIN; mobile @capacitor/cli@9 requires Node >=24). Install Node.js 24 under $ROOT/tools/node24 or set RACEPRO_BUILD_NODE_BIN." >&2
  exit 1
fi
NODE_BIN_DIR=$(dirname "$BUILD_NODE_BIN")
if [[ ! -x "$NODE_BIN_DIR/npm" ]]; then
  log "ERROR: npm not found next to $BUILD_NODE_BIN." >&2
  exit 1
fi
export PATH="$NODE_BIN_DIR:$PATH"
log "Build Node: $NODE_VERSION_RAW ($BUILD_NODE_BIN)"

if [[ ! -f "$DIR/.env" ]]; then
  cp "$BASE_ENV" "$DIR/.env"
fi
for ENV_FILE in "$DIR/.env"; do
  sed -i "s/^PUBLIC_HOST=.*/PUBLIC_HOST=$PUBLIC_HOST/" "$ENV_FILE"
  for RUSTFS_KEY in RUSTFS_API_URL RUSTFS_ACCESS_KEY RUSTFS_SECRET_KEY RUSTFS_BUCKET RUSTFS_REGION; do
    RUSTFS_VALUE="${!RUSTFS_KEY:-}"
    if [[ -n "$RUSTFS_VALUE" ]]; then
      sed -i "/^$RUSTFS_KEY=/d" "$ENV_FILE"
      printf '%s=%s\n' "$RUSTFS_KEY" "$RUSTFS_VALUE" >> "$ENV_FILE"
    fi
  done
done
cp "$BASE_DIR/compose.yaml" "$DIR/compose.yaml"
log "Environment files ready ($DIR/.env, $DIR/compose.yaml)"

# The tracked origin/main archive is the only source of application code.
# Never inherit a stale untracked frontend env file from earlier deployments.
rm -f "$SRC/frontend/.env.local"
node -e 'const s = require(process.argv[1]); for (const k of ["open", "soon", "closed", "full"]) if (!s[k] || typeof s[k].label !== "string") throw Error("Invalid race status mapping: " + k)' "$SRC/backend/status.json"
printf '%s\n' "$RELEASE_VERSION" > "$SRC/VERSION"
log "Source prepared from archive: $SRC (VERSION=$RELEASE_VERSION, SHA=$SOURCE_SHA)"
if [[ -n "$RELEASES_JSON_B64" ]]; then
  mkdir -p "$SRC/shared"
  "$BUILD_NODE_BIN" -e 'const fs=require("fs");fs.writeFileSync(process.argv[2],Buffer.from(process.argv[1],"base64"))' "$RELEASES_JSON_B64" "$SRC/shared/releases.json"
  log "Release notes data injected: $SRC/shared/releases.json"
fi

log "Installing npm dependencies (frontend, mobile, backend)"
rm -rf "$SRC/frontend/node_modules" "$SRC/mobile/node_modules" "$SRC/backend/node_modules" 2>/dev/null || true
(cd "$SRC/frontend" && npm ci --no-audit --no-fund)
(cd "$SRC/mobile" && npm ci --no-audit --no-fund)
(cd "$SRC/backend" && npm ci --omit=dev --no-audit --no-fund)
log "Dependencies installed"

BUILD="$DIR/build-$RELEASE_VERSION"
rm -rf "$BUILD"
mkdir -p "$SECRETS_DIR"
chmod 700 "$SECRETS_DIR"
log "Building staged release $BUILD"
node "$SRC/scripts/deploy-env.mjs" write-vite-env --file "$DEPLOY_ENV_FILE" --override "$OVERRIDE_ENV_FILE" --out "$BUILD_ENV_FILE"
(
  unset VITE_AMAP_JS_KEY VITE_AMAP_SECURITY_JS_CODE VITE_TRACK_MAP_PROVIDER
  if [[ -f "$BUILD_ENV_FILE" ]]; then
    while IFS='=' read -r ENV_KEY ENV_VALUE || [[ -n "$ENV_KEY" ]]; do
      if [[ -z "$ENV_KEY" ]]; then
        continue
      elif [[ "$ENV_KEY" == VITE_AMAP_JS_KEY || "$ENV_KEY" == VITE_AMAP_SECURITY_JS_CODE || "$ENV_KEY" == VITE_TRACK_MAP_PROVIDER ]]; then
        export "$ENV_KEY=$ENV_VALUE"
      else
        echo "Unexpected frontend build env key: $ENV_KEY" >&2
        exit 1
      fi
    done < "$BUILD_ENV_FILE"
  fi
  RACEPRO_STAGE_MAP_ENV_PRELOADED=1 node "$SRC/stage.mjs" --source "$SRC" --out "$BUILD" --version "$RELEASE_VERSION" --sha "$SOURCE_SHA"
)
log "Staged frontend/mobile/backend build complete"
log "Verifying frontend map build"
node "$SRC/scripts/deploy-env.mjs" verify-dist --dir "$BUILD" --file "$DEPLOY_ENV_FILE" --override "$OVERRIDE_ENV_FILE" | tee "$DIR/amap-build-summary.txt"
rm -f "$BUILD_ENV_FILE" "$OVERRIDE_ENV_FILE"
log "Frontend map build verified"

log "Building Docker image racepro:$RELEASE_VERSION"
docker build --pull=false -t "racepro:$RELEASE_VERSION" "$BUILD"
IMAGE_ID=$(docker image inspect "racepro:$RELEASE_VERSION" --format '{{.Id}}')
log "Docker image built: racepro:$RELEASE_VERSION ($IMAGE_ID)"

env_value() {
  awk -F= -v key="$1" '$1 == key { print substr($0, length(key) + 2) }' "$DIR/.env" | tail -n 1
}

PG_CONTAINER=race-intel-db
DB_NAME=$(env_value RACEPRO_DB_NAME)
if [[ -z "$DB_NAME" || ! "$DB_NAME" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*$ ]]; then
  echo "Invalid or missing RACEPRO_DB_NAME in $DIR/.env" >&2
  exit 1
fi
db_query() {
  printf '%s\n' "$1" | docker exec -i -e PGOPTIONS='-c client_min_messages=warning' "$PG_CONTAINER" sh -c 'psql -U "$POSTGRES_USER" -d "$1" -X -q -At -v ON_ERROR_STOP=1' sh "$DB_NAME"
}
db_apply() {
  local migration="$1"
  log "Database migration: $migration"
  docker exec -i -e PGOPTIONS='-c client_min_messages=warning' "$PG_CONTAINER" sh -c 'psql -U "$POSTGRES_USER" -d "$1" -X -q -o /dev/null -v ON_ERROR_STOP=1 -f -' sh "$DB_NAME" < "$SRC/$migration"
}

log "Checking database $DB_NAME"
BASE_READY=$(db_query "SELECT (to_regclass('public.users') IS NOT NULL AND to_regclass('public.races') IS NOT NULL AND to_regclass('public.race_groups') IS NOT NULL)" | tr -d '[:space:]')
if [[ "$BASE_READY" != "t" && "$BASE_READY" != "true" ]]; then
  log "ERROR: Database is missing the base schema (users/races/race_groups); refusing to continue." >&2
  exit 1
fi
log "Database base schema: OK"
LEGACY_AI_KEYS_READY=$(db_query "SELECT to_regclass('public.ai_import_keys') IS NOT NULL" | tr -d '[:space:]')
if [[ "$LEGACY_AI_KEYS_READY" != "t" && "$LEGACY_AI_KEYS_READY" != "true" ]]; then
  log "ERROR: Database preflight failed: required legacy table public.ai_import_keys is missing (backend/editor-details.sql depends on it). Restore/migrate the legacy table before deploying." >&2
  exit 1
fi
log "Database preflight: public.ai_import_keys exists"
EDITOR_READY=$(db_query "SELECT to_regclass('public.race_editor') IS NOT NULL" | tr -d '[:space:]')
if [[ "$EDITOR_READY" != "t" && "$EDITOR_READY" != "true" ]]; then
  db_apply "backend/editor-up.sql"
else
  log "Database migration: backend/editor-up.sql skipped (race_editor already exists)"
fi
for migration in \
  backend/editor-details.sql \
  backend/editor-review-recommendation.sql \
  backend/editor-review-auto-import.sql \
  backend/editor-ai-import.sql \
  backend/profile-up.sql \
  backend/roles-up.sql \
  backend/results-up.sql \
  backend/photos-up.sql \
  backend/trainings-up.sql \
  backend/race-my-races-up.sql \
  backend/accounts-up.sql \
  backend/reviews-up.sql \
  backend/gear-up.sql \
  backend/race-short-ids-up.sql \
  backend/race-refresh-up.sql
do
  db_apply "$migration"
done

export RACEPRO_DB_HOST="$(env_value RACEPRO_DB_HOST)"
export RACEPRO_DB_PORT="$(env_value RACEPRO_DB_PORT)"
export RACEPRO_DB_NAME="$DB_NAME"
export RACEPRO_DB_USER="$(env_value RACEPRO_DB_USER)"
HOST_PGPASS_FILE="$(env_value PGPASS_PATH)"
HOST_PGPASS_FILE="${PGPASSFILE:-$HOST_PGPASS_FILE}"
if [[ "$HOST_PGPASS_FILE" == "/run/secrets/pgpass" ]]; then
  HOST_PGPASS_FILE="$(env_value PGPASS_PATH)"
fi
export PGPASSFILE="$HOST_PGPASS_FILE"
if [[ -z "$RACEPRO_DB_HOST" || -z "$RACEPRO_DB_PORT" || -z "$RACEPRO_DB_USER" || -z "$PGPASSFILE" || ! -f "$PGPASSFILE" ]]; then
  log "ERROR: Database connection settings or PGPASS_PATH are incomplete in $DIR/.env" >&2
  exit 1
fi
log "Running database schema probe"
SCHEMA_PROBE_TMP="$DIR/schema-probe.json.tmp"
if ! node "$SRC/scripts/schema-probe.mjs" > "$SCHEMA_PROBE_TMP"; then
  rm -f "$SCHEMA_PROBE_TMP"
  log "ERROR: Database schema check failed" >&2
  exit 1
fi
if ! SCHEMA_CHECK=$(node -e 'const fs=require("fs"); const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(!r.ok || !r.readOnly) process.exit(1); console.log("Database schema check: OK (" + r.schema.tableCount + " tables, " + r.schema.columnCount + " columns)")' "$SCHEMA_PROBE_TMP"); then
  rm -f "$SCHEMA_PROBE_TMP"
  log "ERROR: Database schema check output is invalid" >&2
  exit 1
fi
mv -f "$SCHEMA_PROBE_TMP" "$DIR/schema-probe.json"
log "$SCHEMA_CHECK"

log "Updating runtime environment and replacing container $CONTAINER"
sed -i "s/^VERSION=.*/VERSION=$RELEASE_VERSION/" "$DIR/.env"
sed -i "s/^PUBLIC_HOST=.*/PUBLIC_HOST=$PUBLIC_HOST/" "$DIR/.env"
WEB_PORT=$(env_value WEB_PORT)
HOST_IP=$(env_value SERVER_BIND_IP)
docker compose -f "$DIR/compose.yaml" --project-directory "$DIR" --env-file "$DIR/.env" up -d --no-build --pull never --wait --wait-timeout 90 web
RUNNING=$(docker inspect "$CONTAINER" --format '{{.Config.Image}}')
HEALTH=$(docker inspect "$CONTAINER" --format '{{.State.Health.Status}}')
test "$RUNNING" = "racepro:$RELEASE_VERSION"
test "$HEALTH" = healthy
log "Container healthy: $RUNNING ($HEALTH)"
printf 'version=%s\nimage=%s\nhealth=%s\npublic_host=%s\nurl=https://%s/\nadmin=https://%s/admin/\nmobile=https://%s/m/\n' "$RELEASE_VERSION" "$RUNNING" "$HEALTH" "$PUBLIC_HOST" "$PUBLIC_HOST" "$PUBLIC_HOST" "$PUBLIC_HOST"
log "Running online acceptance checks"
node "$SRC/scripts/acceptance.mjs" --base-url "https://$PUBLIC_HOST" --expected-version "$RELEASE_VERSION" --expected-sha "$SOURCE_SHA" --container "$CONTAINER" --amap-summary-file "$DIR/amap-build-summary.txt"
log "Online acceptance checks passed"
if [[ -n "$RELEASE_HISTORY_JSON_B64" ]]; then
  "$BUILD_NODE_BIN" -e 'const fs=require("fs");fs.writeFileSync(process.argv[2],Buffer.from(process.argv[1],"base64"))' "$RELEASE_HISTORY_JSON_B64" "$DIR/release-history.json.tmp"
  mv -f "$DIR/release-history.json.tmp" "$DIR/release-history.json"
  log "Release history recorded: $DIR/release-history.json"
fi
printf '{"version":"%s","sha":"%s","image":"racepro:%s","imageId":"%s","deployedAt":"%s"}\n' \
  "$RELEASE_VERSION" "$SOURCE_SHA" "$RELEASE_VERSION" "$IMAGE_ID" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$DIR/last-release.json"
log "Release metadata recorded: $DIR/last-release.json"
printf 'bind=%s:%s\n' "$HOST_IP" "$WEB_PORT"

cleanup_old_deploy_artifacts() {
  log "Cleaning old deployment artifacts (keep current + previous build, last 5 logs)"
  for path in \
    "$DIR"/build-dev-* \
    "$DIR"/incoming-* \
    "$DIR"/source-before-* \
    "$DIR"/source-prev-*
  do
    [[ -e "$path" ]] || continue
    rm -rf -- "$path"
  done
  for path in \
    "$DIR"/incoming-*.tar.gz \
    "$DIR"/source-*.tar.gz \
    "$DIR"/source.tar.gz \
    "$DIR"/racepro-deploy-*.tar.gz \
    "$DIR"/racepro-source-*.tar.gz \
    "$DIR"/racepro-deploy-*.sh \
    "$DIR"/racepro-rollback-*.sh \
    "$DIR"/rollback-*.sh \
    "$DIR"/deploy-*.sh \
    "$DIR"/last-dev-image.txt
  do
    [[ -f "$path" ]] || continue
    rm -f -- "$path"
  done
  local build_candidates=()
  local path
  for path in "$DIR"/build-v*; do
    [[ -d "$path" ]] || continue
    if [[ "$path" == "$BUILD" ]]; then continue; fi
    build_candidates+=("$path")
  done
  if (( ${#build_candidates[@]} > 1 )); then
    local sorted_builds=()
    while IFS= read -r path; do
      [[ -n "$path" ]] && sorted_builds+=("$path")
    done < <(ls -1dt "${build_candidates[@]}" 2>/dev/null || true)
    local i
    for ((i = 1; i < ${#sorted_builds[@]}; i += 1)); do
      rm -rf -- "${sorted_builds[$i]}"
    done
  fi
  local log_candidates=()
  for path in "$DIR"/deploy-*.log; do
    [[ -f "$path" ]] || continue
    if [[ "$path" == "$LOG_FILE" ]]; then continue; fi
    log_candidates+=("$path")
  done
  if (( ${#log_candidates[@]} > 4 )); then
    local sorted_logs=()
    while IFS= read -r path; do
      [[ -n "$path" ]] && sorted_logs+=("$path")
    done < <(ls -1dt "${log_candidates[@]}" 2>/dev/null || true)
    local i
    for ((i = 4; i < ${#sorted_logs[@]}; i += 1)); do
      rm -f -- "${sorted_logs[$i]}"
    done
  fi
  log "Cleanup complete"
}
cleanup_old_deploy_artifacts
log "Deploy completed version=$RELEASE_VERSION sha=$SOURCE_SHA health=$HEALTH log=$LOG_FILE"
REMOTE_EOF
)

remote_script="$remote_header
$remote_body"

if [[ $dry_run == 1 ]]; then
  printf '%s\n' "$remote_script"
  exit 0
fi

if [[ "$command_name" == deploy ]]; then
  for env_key in AMAP_WEB_JS_KEY VITE_AMAP_JS_KEY AMAP_WEB_SECURITY_JS_CODE VITE_AMAP_SECURITY_JS_CODE VITE_TRACK_MAP_PROVIDER; do
    env_value="${!env_key:-}"
    if [[ "$env_value" == *$'\n'* || "$env_value" == *$'\r'* ]]; then
      echo "Environment variable $env_key contains a line break; refusing to forward it." >&2
      exit 2
    fi
  done
  remote_script_file="$(mktemp -t racepro-remote-script.XXXXXX.sh)"
  source_archive=""
  trap 'rm -f ${remote_script_file:+"$remote_script_file"} ${source_archive:+"$source_archive"}' EXIT
  source_archive="$(mktemp -t racepro-source.XXXXXX.tar.gz)"
  printf '%s\n' "$remote_script" > "$remote_script_file"
  git -C "$REPO_ROOT" archive --format=tar.gz --output="$source_archive" "$source_sha"
  ssh_cmd "rm -rf '$REMOTE_DIR/source.new' '$REMOTE_DIR/source.old' && mkdir -p '$REMOTE_DIR/source.new' && tar -C '$REMOTE_DIR/source.new' -xzf - && if [ -d '$REMOTE_DIR/source' ]; then mv '$REMOTE_DIR/source' '$REMOTE_DIR/source.old'; fi && mv '$REMOTE_DIR/source.new' '$REMOTE_DIR/source' && rm -rf '$REMOTE_DIR/source.old'" < "$source_archive"
  {
    for env_key in AMAP_WEB_JS_KEY VITE_AMAP_JS_KEY AMAP_WEB_SECURITY_JS_CODE VITE_AMAP_SECURITY_JS_CODE VITE_TRACK_MAP_PROVIDER; do
      env_value="${!env_key:-}"
      if [[ -n "$env_value" ]]; then
        printf '%s=%s\n' "$env_key" "$env_value"
      fi
    done
  } | ssh_cmd "umask 077 && mkdir -p '$REMOTE_DIR/secrets' && chmod 700 '$REMOTE_DIR/secrets' && rm -f '$REMOTE_DIR/secrets/deploy-override.env' && cat > '$REMOTE_DIR/secrets/deploy-override.env'"
  ssh_cmd "bash -s" < "$remote_script_file"
else
  ssh_cmd "bash -s" <<< "$remote_script"
fi
