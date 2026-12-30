#!/usr/bin/env bash
# Quick deploy ("快速部署"): rebuild the current working tree into a dev tag and
# replace the live racepro-web-1 container. This is the working-tree staging
# workflow; the official versioned release flow is documented in DEPLOY.md and
# uses scripts/release.mjs + scripts/deploy.mjs.
# Does not touch release.mjs, VERSION, or official deployment directories.
# The default deployment does not run database migrations.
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
DB_MODE=none
YES=0
PGLITE_DIR="${RACEPRO_TEST_PGLITE_DIR:-/Users/torolleys/Documents/kong-workspace/forgejo/racepro/backend/data/racepro-pglite}"
NETCATTY_SESSION_ID="${RACEPRO_NETCATTY_SESSION_ID:-}"

usage() {
  cat <<'EOF'
Usage: scripts/deploy.sh [command] [options]

Commands:
  deploy             Rebuild the current working tree and replace racepro-web-1 (default)
  status             Show remote container, image, health and access URL
  rollback [tag]     Recreate racepro-web-1 with an existing local image; default 0.1.15
  rollback --release <id>
                     Read deployments/<id>/release.json and switch back to its
                     previousImageId/previousVersion (database untouched)
  netcatty-plan      Print Netcatty terminal_execute commands for the active session

Options:
  --db none          Keep the database unchanged (default)
  --db reset         Create a fresh race_intel_dev_<timestamp> database and point staging at it
  --db import        Backup race_intel, then insert-only import validated PGlite race rows;
                     PGlite must be exported on a machine with Node/pglite installed
  --release <id>     With rollback: read previous image/tag from release.json
  --pglite-dir PATH  Source PGlite directory for --db import
  --pglite-sql PATH  Supply a pre-generated insert-only SQL file for --db import
  --yes              Required for --db reset or --db import
  --dry-run          Print the remote deployment script without executing it
  -h, --help         Show this help

Examples:
  scripts/deploy.sh
  scripts/deploy.sh --dry-run
  scripts/deploy.sh status
  scripts/deploy.sh rollback 0.1.15
  scripts/deploy.sh rollback --release prod-20261230-abcdef
  scripts/deploy.sh --db import --yes
  scripts/deploy.sh netcatty-plan

scripts/deploy-test.sh is kept as a backward-compatible alias for scripts/deploy.sh.

This quick deploy workflow builds a dev-<timestamp> image for the working tree;
it is separate from the official versioned release (DEPLOY.md, release.mjs,
deploy.mjs). The default deployment does not run migrations. --db reset creates a
database and applies its setup SQL; --db import explicitly inserts data and
keeps its pre-import backup. Container rollback leaves photo rows, object-storage
keys and the database intact. Browser localStorage data is not included.
EOF
}

command_name=deploy
rollback_tag=0.1.15
release_id=""
dry_run=0
pglite_sql=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    deploy|status|rollback|netcatty-plan) command_name="$1"; shift ;;
    --db) DB_MODE="${2:-}"; shift 2 ;;
    --release) release_id="${2:-}"; shift 2 ;;
    --pglite-dir) PGLITE_DIR="${2:-}"; shift 2 ;;
    --pglite-sql) pglite_sql="${2:-}"; shift 2 ;;
    --yes) YES=1; shift ;;
    --dry-run) dry_run=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) if [[ "$command_name" == rollback && "$rollback_tag" == 0.1.15 && -z "$release_id" ]]; then rollback_tag="$1"; shift; else echo "Unknown argument: $1" >&2; usage >&2; exit 2; fi ;;
  esac
done

if [[ "$command_name" != rollback && -n "$release_id" ]]; then
  echo "--release is only valid with rollback" >&2; exit 2
fi
if [[ -n "$release_id" && ! "$release_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]]; then
  echo "Invalid --release ID: $release_id" >&2; exit 2
fi
if [[ "$command_name" == rollback && "$rollback_tag" == 0.1.15 && $# -gt 0 ]]; then
  echo "Unknown argument: $1" >&2; exit 2
fi
if [[ "$DB_MODE" != none && "$DB_MODE" != reset && "$DB_MODE" != import ]]; then
  echo "Invalid --db value: $DB_MODE" >&2; exit 2
fi
if [[ "$DB_MODE" != none && "$YES" != 1 ]]; then
  echo "--db $DB_MODE requires --yes" >&2; exit 2
fi
if [[ -n "$pglite_sql" && ( "$DB_MODE" != import || ! -f "$pglite_sql" ) ]]; then
  echo "--pglite-sql requires --db import and an existing readable file" >&2; exit 2
fi

ssh_cmd() {
  ssh -o BatchMode=yes -o ConnectTimeout=10 -p "$SSH_PORT" "$SSH_USER@$SSH_HOST" "$@"
}

source_sha=$(git -C "$REPO_ROOT" rev-parse HEAD)
source_dirty=$(git -C "$REPO_ROOT" status --porcelain --untracked-files=all | wc -l | tr -d ' ')
source_label="$source_sha-$source_dirty"

remote_script=$(cat <<REMOTE_EOF
set -euo pipefail
ROOT='$REMOTE_ROOT'
DIR="\$ROOT/staging-dev"
BASE_ENV='$BASE_ENV'
CONTAINER='$CONTAINER'
PUBLIC_HOST='$PUBLIC_HOST'
DB_MODE='$DB_MODE'
CMD='$command_name'
ROLLBACK_TAG='$rollback_tag'
RELEASE_ID='$release_id'
SOURCE_LABEL='$source_label'
SOURCE_SHA='$source_sha'
mkdir -p "\$DIR"

if [[ "\$CMD" == status ]]; then
  docker inspect "\$CONTAINER" --format '{{.Config.Image}} {{.State.Health.Status}}'
  test -f "\$DIR/.env" && grep -E '^(VERSION|PUBLIC_HOST|SERVER_BIND_IP|WEB_PORT|RACEPRO_DB_NAME)=' "\$DIR/.env" || true
  STATUS_HOST=\$(grep '^PUBLIC_HOST=' "\$DIR/.env" 2>/dev/null | cut -d= -f2- || true)
  test "\$STATUS_HOST" = "\$PUBLIC_HOST"
  curl -fsS "https://\$PUBLIC_HOST/status.json" || true
  printf '\n'
  exit 0
fi

if [[ "\$CMD" == rollback ]]; then
  test -f "\$DIR/.env" || cp "\$BASE_ENV" "\$DIR/.env"
  PREV_IMAGE_ID=''
  PREV_VERSION=''
  PREV_SHA=''
  if [[ -n "\$RELEASE_ID" ]]; then
    RELEASE_JSON="\$ROOT/deployments/\$RELEASE_ID/release.json"
    test -f "\$RELEASE_JSON"
    PREV_IMAGE_ID=\$(node -e 'const r=require(process.argv[1]); if(!r.previousImageId) process.exit(3); process.stdout.write(r.previousImageId)' "\$RELEASE_JSON")
    PREV_VERSION=\$(node -e 'const r=require(process.argv[1]); process.stdout.write(r.previousVersion||"")' "\$RELEASE_JSON")
    PREV_SHA=\$(node -e 'const r=require(process.argv[1]); process.stdout.write(r.previousSha||"")' "\$RELEASE_JSON")
    test -n "\$PREV_IMAGE_ID"
    docker image inspect "\$PREV_IMAGE_ID" --format '{{.Id}}' >/dev/null
    if [[ -n "\$PREV_VERSION" ]]; then
      ROLLBACK_TAG="\$PREV_VERSION"
      if ! docker image inspect "racepro:\$ROLLBACK_TAG" --format '{{.Id}}' 2>/dev/null | grep -Fxq "\$PREV_IMAGE_ID"; then
        if docker image inspect "racepro:\$ROLLBACK_TAG" >/dev/null 2>&1; then
          ROLLBACK_TAG="rollback-\$RELEASE_ID"
        fi
        docker tag "\$PREV_IMAGE_ID" "racepro:\$ROLLBACK_TAG"
      fi
    else
      ROLLBACK_TAG="rollback-\$RELEASE_ID"
      docker tag "\$PREV_IMAGE_ID" "racepro:\$ROLLBACK_TAG"
    fi
  else
    docker image inspect "racepro:\$ROLLBACK_TAG" >/dev/null
  fi
  cp "\$DIR/.env" "\$DIR/.env.rollback-bak"
  if [[ -f "\$DIR/.env.pre-dev" ]]; then
    sed -i "s/^VERSION=.*/VERSION=\$ROLLBACK_TAG/" "\$DIR/.env.pre-dev"
    cp "\$DIR/.env.pre-dev" "\$DIR/.env"
  else
    sed -i "s/^VERSION=.*/VERSION=\$ROLLBACK_TAG/" "\$DIR/.env"
  fi
  sed -i "s/^PUBLIC_HOST=.*/PUBLIC_HOST=\$PUBLIC_HOST/" "\$DIR/.env"
  docker compose -f "\$DIR/compose.yaml" --project-directory "\$DIR" --env-file "\$DIR/.env" up -d --no-build --pull never --wait --wait-timeout 90 web
  if [[ -n "\$PREV_IMAGE_ID" ]]; then
    RUNNING_ID=\$(docker inspect "\$CONTAINER" --format '{{.Image}}')
    test "\$RUNNING_ID" = "\$PREV_IMAGE_ID"
  fi
  docker inspect "\$CONTAINER" --format '{{.Config.Image}} {{.State.Health.Status}}'
  grep -E '^(VERSION|PUBLIC_HOST|WEB_PORT|RACEPRO_DB_NAME)=' "\$DIR/.env"
  if [[ -f "\$DIR/acceptance.mjs" ]]; then
    ACCEPT_ARGS=(--base-url "https://\$PUBLIC_HOST" --container "\$CONTAINER")
    if [[ -n "\$PREV_VERSION" && -n "\$PREV_SHA" ]]; then
      ACCEPT_ARGS+=(--expected-version "\$PREV_VERSION" --expected-sha "\$PREV_SHA")
    fi
    node "\$DIR/acceptance.mjs" "\${ACCEPT_ARGS[@]}"
  else
    curl -fsS "https://\$PUBLIC_HOST/status.json" || true
    printf '\\n'
  fi
  exit 0
fi

if [[ "\$CMD" == deploy ]]; then
  SECRETS_DIR="\$DIR/secrets"
  DEPLOY_ENV_FILE="\${RACEPRO_DEPLOY_ENV_FILE:-$REMOTE_ROOT/secrets/deploy.env}"
  OVERRIDE_ENV_FILE="\$SECRETS_DIR/deploy-override.env"
  BUILD_ENV_FILE="\$SECRETS_DIR/frontend-build.env"
  cleanup_frontend_env() { rm -f "\$BUILD_ENV_FILE" "\$OVERRIDE_ENV_FILE"; }
  trap cleanup_frontend_env EXIT
  test -f "\$BASE_ENV"
  BASE_DIR=\$(dirname "\$BASE_ENV")
  test -f "\$BASE_DIR/compose.yaml"
  test -d "\$DIR/source"
  if [[ ! -f "\$DIR/.env" ]]; then
    cp "\$BASE_ENV" "\$DIR/.env"
    cp "\$BASE_ENV" "\$DIR/.env.pre-dev"
  elif [[ ! -f "\$DIR/.env.pre-dev" ]]; then
    cp "\$DIR/.env" "\$DIR/.env.pre-dev"
  fi
  for ENV_FILE in "\$DIR/.env" "\$DIR/.env.pre-dev"; do
    sed -i "s/^PUBLIC_HOST=.*/PUBLIC_HOST=\$PUBLIC_HOST/" "\$ENV_FILE"
    for RUSTFS_KEY in RUSTFS_API_URL RUSTFS_ACCESS_KEY RUSTFS_SECRET_KEY RUSTFS_BUCKET RUSTFS_REGION; do
      RUSTFS_VALUE="\${!RUSTFS_KEY:-}"
      if [[ -n "\$RUSTFS_VALUE" ]]; then
        sed -i "/^\$RUSTFS_KEY=/d" "\$ENV_FILE"
        printf '%s=%s\n' "\$RUSTFS_KEY" "\$RUSTFS_VALUE" >> "\$ENV_FILE"
      fi
    done
  done
  cp "\$BASE_DIR/compose.yaml" "\$DIR/compose.yaml"
  cp "\$DIR/.env" "\$DIR/.env.bak"
  STAMP=\$(date +%Y%m%d-%H%M%S)
  DEV_TAG=dev-\$STAMP
  SRC="\$DIR/source"
  # Never inherit a stale untracked frontend env file from earlier quick deploys.
  rm -f "\$SRC/frontend/.env.local"
  node -e 'const s = require(process.argv[1]); for (const k of ["open", "soon", "closed", "full"]) if (!s[k] || typeof s[k].label !== "string") throw Error("Invalid race status mapping: " + k)' "\$SRC/backend/status.json"
  printf '%s\\n' '\$SOURCE_LABEL' > "\$SRC/VERSION"
  mkdir -p "\$SRC/frontend/dist"
  printf '{"version":"%s","sha":"%s"}\\n' "\$DEV_TAG" "\$SOURCE_LABEL" > "\$SRC/frontend/dist/status.json"
  rm -rf "\$SRC/frontend/node_modules" "\$SRC/mobile/node_modules" "\$SRC/backend/node_modules" 2>/dev/null || true
  (cd "\$SRC/frontend" && npm ci --no-audit --no-fund)
  (cd "\$SRC/mobile" && npm ci --no-audit --no-fund)
  BUILD="\$DIR/build-\$DEV_TAG"
  mkdir -p "\$BUILD/backend"
  cp "\$SRC/Dockerfile" "\$SRC/compose.yaml" "\$SRC/.dockerignore" "\$SRC/admin.mjs" "\$SRC/readonly.mjs" "\$BUILD/"
  cp "\$SRC/backend/"*.mjs "\$SRC/backend/package.json" "\$SRC/backend/package-lock.json" "\$SRC/backend/status.json" "\$BUILD/backend/"
  mkdir -p "\$SECRETS_DIR"
  chmod 700 "\$SECRETS_DIR"
  node "\$SRC/scripts/deploy-env.mjs" write-vite-env --file "\$DEPLOY_ENV_FILE" --override "\$OVERRIDE_ENV_FILE" --out "\$BUILD_ENV_FILE"
  (
    unset VITE_AMAP_JS_KEY VITE_AMAP_SECURITY_JS_CODE VITE_TRACK_MAP_PROVIDER
    if [[ -f "\$BUILD_ENV_FILE" ]]; then
      while IFS='=' read -r ENV_KEY ENV_VALUE || [[ -n "\$ENV_KEY" ]]; do
        if [[ -z "\$ENV_KEY" ]]; then
          continue
        elif [[ "\$ENV_KEY" == VITE_AMAP_JS_KEY || "\$ENV_KEY" == VITE_AMAP_SECURITY_JS_CODE || "\$ENV_KEY" == VITE_TRACK_MAP_PROVIDER ]]; then
          export "\$ENV_KEY=\$ENV_VALUE"
        else
          echo "Unexpected frontend build env key: \$ENV_KEY" >&2
          exit 1
        fi
      done < "\$BUILD_ENV_FILE"
    fi
    (cd "\$SRC/frontend" && node node_modules/vite/bin/vite.js build --mode production --configLoader runner --outDir "\$BUILD/frontend/dist")
    (cd "\$SRC/frontend" && node node_modules/vite/bin/vite.js build --mode admin --configLoader runner --outDir "\$BUILD/frontend/dist/admin")
  )
  node "\$SRC/scripts/deploy-env.mjs" verify-dist --dir "\$BUILD" --file "\$DEPLOY_ENV_FILE" --override "\$OVERRIDE_ENV_FILE"
  rm -f "\$BUILD_ENV_FILE" "\$OVERRIDE_ENV_FILE"
  (cd "\$SRC/mobile" && node node_modules/vite/bin/vite.js build --mode web --configLoader runner --outDir "\$BUILD/frontend/dist/m" --emptyOutDir)
  printf '{"version":"%s","sha":"%s"}\\n' "0.0.0" "\$SOURCE_SHA" > "\$BUILD/frontend/dist/status.json"
  docker build --pull=false -t "racepro:\$DEV_TAG" "\$BUILD"
  IMAGE_ID=\$(docker image inspect "racepro:\$DEV_TAG" --format '{{.Id}}')
  printf 'image=%s\\nid=%s\\n' "\$DEV_TAG" "\$IMAGE_ID" > "\$DIR/last-dev-image.txt"
  PG_CONTAINER=race-intel-db

  if [[ "\$DB_MODE" == reset ]]; then
    DB_NAME=race_intel_dev_\$STAMP
    PG_CONTAINER=race-intel-db
    docker exec "\$PG_CONTAINER" sh -c "createdb -U \\"\\\$POSTGRES_USER\\" \$DB_NAME"
    for migration in up review-recommendation ai-import details; do
      docker cp "\$SRC/backend/editor-\$migration.sql" "\$PG_CONTAINER:/tmp/staging-editor-\$migration.sql"
      docker exec "\$PG_CONTAINER" sh -c "psql -U \\"\\\$POSTGRES_USER\\" -d \$DB_NAME -v ON_ERROR_STOP=1 -f /tmp/staging-editor-\$migration.sql"
    done
    docker cp "\$SRC/backend/results-up.sql" "\$PG_CONTAINER:/tmp/staging-results-up.sql"
    docker exec "\$PG_CONTAINER" sh -c "psql -U \\"\\\$POSTGRES_USER\\" -d \$DB_NAME -v ON_ERROR_STOP=1 -f /tmp/staging-results-up.sql"
    sed -i "s/^RACEPRO_DB_NAME=.*/RACEPRO_DB_NAME=\$DB_NAME/" "\$DIR/.env"
  fi

  if [[ "\$DB_MODE" == import ]]; then
    test -f "\$DIR/staging-import.sql"
    PG_CONTAINER=race-intel-db
    docker cp "\$DIR/staging-import.sql" "\$PG_CONTAINER:/tmp/staging-import.sql"
    docker exec "\$PG_CONTAINER" sh -c "psql -U \\"\\\$POSTGRES_USER\\" -d race_intel -v ON_ERROR_STOP=1 -f /tmp/staging-import.sql"
  fi

  sed -i "s/^VERSION=.*/VERSION=\$DEV_TAG/" "\$DIR/.env"
  sed -i "s/^PUBLIC_HOST=.*/PUBLIC_HOST=\$PUBLIC_HOST/" "\$DIR/.env"
  WEB_PORT=\$(grep '^WEB_PORT=' "\$DIR/.env" | cut -d= -f2-)
  HOST_IP=\$(grep '^SERVER_BIND_IP=' "\$DIR/.env" | cut -d= -f2-)
  docker compose -f "\$DIR/compose.yaml" --project-directory "\$DIR" --env-file "\$DIR/.env" up -d --no-build --pull never --wait --wait-timeout 90 web
  RUNNING=\$(docker inspect "\$CONTAINER" --format '{{.Config.Image}}')
  HEALTH=\$(docker inspect "\$CONTAINER" --format '{{.State.Health.Status}}')
  test "\$RUNNING" = "racepro:\$DEV_TAG"
  test "\$HEALTH" = healthy
  printf 'image=%s\\nhealth=%s\\npublic_host=%s\\nurl=https://%s/\\nadmin=https://%s/admin/\\nmobile=https://%s/m/\\n' "\$DEV_TAG" "\$HEALTH" "\$PUBLIC_HOST" "\$PUBLIC_HOST" "\$PUBLIC_HOST" "\$PUBLIC_HOST"
  node "\$SRC/scripts/acceptance.mjs" --base-url "https://\$PUBLIC_HOST" --expected-sha "\$SOURCE_SHA" --container "\$CONTAINER"
  printf 'bind=%s:%s\\n' "\$HOST_IP" "\$WEB_PORT"
fi
REMOTE_EOF
)

if [[ "$command_name" == netcatty-plan ]]; then
  if [[ -n "$NETCATTY_SESSION_ID" ]]; then
    printf '%s\n' "Use Netcatty terminal_execute with sessionId $NETCATTY_SESSION_ID after confirming via get_environment that it is the active home-rocky session:"
  else
    printf '%s\n' 'Run Netcatty get_environment, select the active home-rocky sessionId, then call terminal_execute with:'
  fi
  printf '%s\n' "$remote_script"
  exit 0
fi

if [[ $dry_run == 1 ]]; then
  printf '%s\n' "$remote_script"
  exit 0
fi

if [[ "$DB_MODE" == import ]]; then
  if [[ -z "$pglite_sql" ]]; then
    test -d "$PGLITE_DIR"
    pglite_sql="$(mktemp -t racepro-pglite-import.XXXXXX.sql)"
    node "$REPO_ROOT/scripts/export-pglite-races.mjs" "$PGLITE_DIR" "$pglite_sql"
  fi
  backup_name="race-intel-before-import-$(date +%Y%m%d-%H%M%S).dump"
  ssh_cmd "mkdir -p '$REMOTE_ROOT/backups' && docker exec race-intel-db sh -c 'pg_dump -U \"\$POSTGRES_USER\" -Fc -d race_intel' > '$REMOTE_ROOT/backups/$backup_name' && chmod 600 '$REMOTE_ROOT/backups/$backup_name' && sha256sum '$REMOTE_ROOT/backups/$backup_name'"
  ssh_cmd "cat > '$REMOTE_DIR/staging-import.sql'" < "$pglite_sql"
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
  source_archive="$(mktemp -t racepro-source.XXXXXX.tar.gz)"
  printf '%s\n' "$remote_script" > "$remote_script_file"
  tar --format=ustar -C "$REPO_ROOT" -czf "$source_archive" \
    --exclude=.git --exclude=node_modules --exclude=dist --exclude=.env.local --exclude=secrets \
    --exclude=backend/data --exclude=scripts/deploy.sh --exclude=scripts/deploy-test.sh .
  ssh_cmd "mkdir -p '$REMOTE_DIR/source' && tar -C '$REMOTE_DIR/source' -xzf -" < "$source_archive"
  {
    for env_key in AMAP_WEB_JS_KEY VITE_AMAP_JS_KEY AMAP_WEB_SECURITY_JS_CODE VITE_AMAP_SECURITY_JS_CODE VITE_TRACK_MAP_PROVIDER; do
      env_value="${!env_key:-}"
      if [[ -n "$env_value" ]]; then
        printf '%s=%s\n' "$env_key" "$env_value"
      fi
    done
  } | ssh_cmd "umask 077 && mkdir -p '$REMOTE_DIR/secrets' && chmod 700 '$REMOTE_DIR/secrets' && rm -f '$REMOTE_DIR/secrets/deploy-override.env' && cat > '$REMOTE_DIR/secrets/deploy-override.env'"
  ssh_cmd "bash -s" < "$remote_script_file"
  rm -f "$remote_script_file" "$source_archive"
else
  if [[ "$command_name" == rollback ]]; then
    ssh_cmd "mkdir -p '$REMOTE_DIR' && cat > '$REMOTE_DIR/acceptance.mjs'" < "$REPO_ROOT/scripts/acceptance.mjs"
  fi
  ssh_cmd "bash -s" <<< "$remote_script"
fi
