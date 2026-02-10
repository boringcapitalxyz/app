#!/usr/bin/env bash
set -euo pipefail

tmp_dir="./tmp"
pid_file="${tmp_dir}/dev.pid"
log_file="${tmp_dir}/dev.log"
port_file="${tmp_dir}/dev.port"

mkdir -p "${tmp_dir}"
: >"${log_file}"

md5_hex() {
  if command -v md5sum >/dev/null 2>&1; then
    printf '%s' "$1" | md5sum | awk '{print $1}'
    return 0
  fi

  if command -v md5 >/dev/null 2>&1; then
    md5 -q -s "$1"
    return 0
  fi

  echo "ERROR: missing md5sum/md5; can't derive dev port" >&2
  return 1
}

port_pids() {
  local port="$1"
  lsof -tiTCP:"${port}" -sTCP:LISTEN 2>/dev/null || true
}

port_from_pwd() {
  local cwd hash8 hash port
  cwd="$(pwd -P)"
  hash="$(md5_hex "${cwd}")"
  hash8="${hash:0:8}"

  # Stable port per directory. Range: 40000-59999.
  port=$((40000 + (0x${hash8} % 20000)))
  echo "${port}"
}

port="$(port_from_pwd)"
echo "${port}" >"${port_file}"

ts="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
{
  echo "[${ts}] dev starting"
  echo "[${ts}] cwd=$(pwd -P)"
  echo "[${ts}] port=${port}"
  echo "[${ts}] pid_file=${pid_file}"
  echo "[${ts}] log_file=${log_file}"
} >>"${log_file}"

existing_pids="$(port_pids "${port}" | tr '\n' ' ' | xargs echo -n || true)"
if [[ -n "${existing_pids}" ]]; then
  echo "[${ts}] killing existing listeners on port ${port}: ${existing_pids}" >>"${log_file}"
  kill ${existing_pids} 2>/dev/null || true
  sleep 0.5

  existing_pids="$(port_pids "${port}" | tr '\n' ' ' | xargs echo -n || true)"
  if [[ -n "${existing_pids}" ]]; then
    echo "[${ts}] force killing listeners on port ${port}: ${existing_pids}" >>"${log_file}"
    kill -9 ${existing_pids} 2>/dev/null || true
  fi
fi

server_pid=""
tail_pid=""

cleanup() {
  set +e

  if [[ -n "${tail_pid}" ]] && kill -0 "${tail_pid}" 2>/dev/null; then
    kill "${tail_pid}" 2>/dev/null || true
    wait "${tail_pid}" 2>/dev/null || true
  fi

  if [[ -n "${server_pid}" ]] && kill -0 "${server_pid}" 2>/dev/null; then
    kill "${server_pid}" 2>/dev/null || true
    sleep 0.5
  fi

  # If pnpm spawned a child that kept listening, ensure the port is freed.
  leftover_pids="$(port_pids "${port}")"
  if [[ -n "${leftover_pids}" ]]; then
    kill ${leftover_pids} 2>/dev/null || true
    sleep 0.5
    leftover_pids="$(port_pids "${port}")"
    if [[ -n "${leftover_pids}" ]]; then
      kill -9 ${leftover_pids} 2>/dev/null || true
    fi
  fi
}

trap cleanup EXIT INT TERM

(
  export PORT="${port}"
  exec pnpm exec vite dev --host --port "${port}" "$@"
) >>"${log_file}" 2>&1 &

server_pid="$!"
echo "${server_pid}" >"${pid_file}"

echo "dev port: ${port}"
echo "dev pid:  ${pid_file}"
echo "dev log:  ${log_file}"

tail -n +1 -f "${log_file}" &
tail_pid="$!"

wait "${server_pid}"
