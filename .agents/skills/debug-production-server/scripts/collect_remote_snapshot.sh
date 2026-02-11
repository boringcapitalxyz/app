#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  collect_remote_snapshot.sh --host <ssh-target> --app-path <remote-path> [options]

Required:
  --host <ssh-target>       SSH target (alias or user@host)
  --app-path <remote-path>  Remote application directory

Optional:
  --service <name>          Service/container name for focused logs
  --lines <n>               Log tail lines (default: 300)
  --output <path>           Local output file (default: tmp/prod-debug-<host>-<timestamp>.log)

Example:
  collect_remote_snapshot.sh \
    --host pikespeakraw \
    --app-path /fulldisk/boring-capital \
    --service app \
    --lines 400
EOF
}

host=""
app_path=""
service=""
lines="300"
output=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host)
      host="${2:-}"
      shift 2
      ;;
    --app-path)
      app_path="${2:-}"
      shift 2
      ;;
    --service)
      service="${2:-}"
      shift 2
      ;;
    --lines)
      lines="${2:-}"
      shift 2
      ;;
    --output)
      output="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ -z "$host" || -z "$app_path" ]]; then
  echo "Both --host and --app-path are required." >&2
  usage
  exit 2
fi

if ! [[ "$lines" =~ ^[0-9]+$ ]]; then
  echo "--lines must be an integer." >&2
  exit 2
fi

timestamp="$(date -u +"%Y%m%dT%H%M%SZ")"
safe_host="$(echo "$host" | sed 's/[^A-Za-z0-9._-]/_/g')"
if [[ -z "$output" ]]; then
  mkdir -p tmp
  output="tmp/prod-debug-${safe_host}-${timestamp}.log"
fi

read -r -d '' remote_script <<'EOF' || true
set -euo pipefail

APP_PATH="$1"
SERVICE="$2"
LINES="$3"

section() {
  printf '\n===== %s =====\n' "$1"
}

section "timestamp"
date -u +"%Y-%m-%dT%H:%M:%SZ"

section "host"
hostname || true

section "kernel"
uname -a || true

section "uptime"
uptime || true

section "app_path"
echo "$APP_PATH"
if [[ ! -d "$APP_PATH" ]]; then
  echo "ERROR: app path does not exist"
  exit 2
fi

cd "$APP_PATH"

section "cwd"
pwd

section "ls_app_path"
ls -la

section "release_state"
if [[ -L current ]]; then
  echo "current -> $(readlink current)"
fi
if [[ -d releases ]]; then
  ls -la releases | tail -n 40
fi

section "docker_and_compose"
if command -v docker >/dev/null 2>&1; then
  docker --version || true
  if docker compose version >/dev/null 2>&1; then
    docker compose version || true
    section "compose_services"
    docker compose ps --services || true
    section "compose_ps"
    docker compose ps || true
    if [[ -n "$SERVICE" ]]; then
      section "compose_logs_service_${SERVICE}_tail_${LINES}"
      docker compose logs "$SERVICE" --tail "$LINES" || true
    else
      section "compose_logs_all_tail_${LINES}"
      docker compose logs --tail "$LINES" || true
    fi
  else
    echo "docker compose plugin unavailable"
  fi
else
  echo "docker unavailable"
fi

section "process_top"
ps -eo pid,ppid,etime,pcpu,pmem,args --sort=-pcpu | head -n 50 || true

section "disk_memory"
df -h || true
free -h || true

section "env_keys"
if [[ -f .env.production ]]; then
  grep -E '^[A-Za-z_][A-Za-z0-9_]*=' .env.production | cut -d= -f1 | sort -u
elif [[ -f .env ]]; then
  grep -E '^[A-Za-z_][A-Za-z0-9_]*=' .env | cut -d= -f1 | sort -u
else
  echo "no .env.production or .env found"
fi

section "build_artifacts"
if [[ -d .output ]]; then
  find .output -maxdepth 3 -type d | sed -n '1,140p'
else
  echo ".output not found"
fi
EOF

echo "Collecting diagnostics from $host:$app_path ..."
ssh "$host" "bash -s -- '$app_path' '$service' '$lines'" <<<"$remote_script" | tee "$output"
echo "Saved snapshot: $output"
