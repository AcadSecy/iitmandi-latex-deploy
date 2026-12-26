#!/bin/bash
#   run-iphone.sh WORK-DIRECTORY OUTPUT-DIRECTORY
set -uo pipefail
work=$1 out=$2
mkdir -p "$out"
name=${IPHONE:-iPhone 17e}
export APPIUM_HOME="${APPIUM_HOME:-$RUNNER_TEMP/appium}"

report_machine() {
  echo "Machine: ncpu=$(sysctl -n hw.ncpu 2>/dev/null || echo '?') mem=$(sysctl -n hw.memsize 2>/dev/null || echo '?') load=$(sysctl -n vm.loadavg 2>/dev/null || echo '?')"
  vm_stat 2>/dev/null | head -n 10 || true
  limactl shell --workdir / portal sh -c 'echo "VM: nproc=$(nproc) load=$(cat /proc/loadavg)"; free -h; sudo docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}"' 2>/dev/null || true
}

appium_pid=""
cleanup() {
  if [ -n "$appium_pid" ]; then
    kill "$appium_pid" 2>/dev/null || true
  fi
  pkill -f "[a]ppium --port 4723" 2>/dev/null || true
  for _ in $(seq 1 10); do
    { [ -n "$appium_pid" ] && kill -0 "$appium_pid" 2>/dev/null; } || pgrep -f "[a]ppium --port 4723" > /dev/null || break
    sleep 1
  done
  if [ -n "$appium_pid" ]; then
    kill -9 "$appium_pid" 2>/dev/null || true
    wait "$appium_pid" 2>/dev/null || true
  fi
  pkill -9 -f "[a]ppium --port 4723" 2>/dev/null || true
}
trap cleanup EXIT

device=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
found = json.load(sys.stdin.buffer)["devices"]
newest = max((k for k in found if ".iOS-" in k), key=lambda k: [int(n) for n in k.split("iOS-")[1].split("-")])
print(next(d["udid"] for d in found[newest] if d["name"] == sys.argv[1]))' "$name")
if [ -z "$device" ]; then
  echo "simulator not found: $name"
  exit 1
fi

report_machine
if ! pgrep -x Simulator > /dev/null; then
  open -a Simulator --args -CurrentDeviceUDID "$device" || true
fi
xcrun simctl bootstatus "$device" -b | tail -n 1
xcrun simctl list devices booted || true

pkill -f "[a]ppium --port 4723" 2>/dev/null || true
sleep 1
(cd "$APPIUM_HOME" && exec npx appium --port 4723 --keep-alive-timeout 1200 --log-timestamp --log-no-colors > "$out/appium.log" 2>&1) &
appium_pid=$!
ready=0
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null http://127.0.0.1:4723/status 2>/dev/null; then
    ready=1
    break
  fi
  kill -0 "$appium_pid" 2>/dev/null || break
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  echo "appium /status not ready"
  tail -n 40 "$out/appium.log" || true
  exit 1
fi
python3 -u iphonesafari.py http://127.0.0.1:8080 "$work" "$out" "$device"
