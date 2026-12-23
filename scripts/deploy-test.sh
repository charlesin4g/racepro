#!/usr/bin/env bash
# Backward-compatible alias for scripts/deploy.sh ("快速部署").
set -euo pipefail
exec "$(dirname "${BASH_SOURCE[0]}")/deploy.sh" "$@"
