#!/bin/bash
#   run-mac.sh WORK-DIRECTORY OUTPUT-DIRECTORY
set -uo pipefail
work=$1 out=$2
mkdir -p "$out"

report_machine() {
  echo "Machine: ncpu=$(sysctl -n hw.ncpu 2>/dev/null || echo '?') mem=$(sysctl -n hw.memsize 2>/dev/null || echo '?') load=$(sysctl -n vm.loadavg 2>/dev/null || echo '?')"
  vm_stat 2>/dev/null | head -n 10 || true
  limactl shell --workdir / portal sh -c 'echo "VM: nproc=$(nproc) load=$(cat /proc/loadavg)"; free -h; sudo docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}"' 2>/dev/null || true
}

stop_safari() {
  if [ -n "${driver_pid:-}" ]; then
    kill "$driver_pid" 2>/dev/null || true
  fi
  pkill -x safaridriver 2>/dev/null || true
  pkill -x Safari 2>/dev/null || true
  for _ in $(seq 1 10); do
    { [ -n "${driver_pid:-}" ] && kill -0 "$driver_pid" 2>/dev/null; } || pgrep -x safaridriver > /dev/null || pgrep -x Safari > /dev/null || break
    sleep 1
  done
  if [ -n "${driver_pid:-}" ]; then
    kill -9 "$driver_pid" 2>/dev/null || true
    wait "$driver_pid" 2>/dev/null || true
    driver_pid=""
  fi
  pkill -9 -x safaridriver 2>/dev/null || true
  pkill -9 -x Safari 2>/dev/null || true
}

copy_logs() {
  if [ -d "$HOME/Library/Logs/com.apple.WebDriver" ]; then
    mkdir -p "$out/webdriver-logs"
    cp -a "$HOME/Library/Logs/com.apple.WebDriver/." "$out/webdriver-logs/" 2>/dev/null || true
  fi
}

cleanup() {
  stop_safari
  copy_logs
}
trap cleanup EXIT

start_driver() {
  local log=$1
  stop_safari
  safaridriver -p 4444 --diagnose > "$log" 2>&1 &
  driver_pid=$!
  for _ in $(seq 1 30); do
    curl -fsS -o /dev/null http://127.0.0.1:4444/status 2>/dev/null && return 0
    kill -0 "$driver_pid" 2>/dev/null || break
    sleep 1
  done
  echo "safaridriver /status not ready"
  cat "$log" || true
  return 1
}

report_machine
sudo safaridriver --enable || exit 1

driver_pid=""
start_driver "$out/safaridriver.log" || exit 1
python3 -u macsafari.py http://127.0.0.1:8080 "$work" "$out"
rc=$?
if [ "$rc" -eq 3 ]; then
  echo "retrying Safari session once with safaridriver restarted"
  report_machine
  start_driver "$out/safaridriver-retry.log" || exit 1
  python3 -u macsafari.py http://127.0.0.1:8080 "$work" "$out"
  rc=$?
fi
exit "$rc"
