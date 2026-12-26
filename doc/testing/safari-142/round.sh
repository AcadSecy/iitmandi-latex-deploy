#!/bin/bash
# While the checks are being written: run them, then again for each new version
# of this directory on the branch, on the portal that is already up.
#   round.sh mac|iphone NUMBER
set -uo pipefail
kind=$1 n=$2
here=$(cd "$(dirname "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
out="$RUNNER_TEMP/out/$n"; last="$RUNNER_TEMP/last-tree"; code_dir="$RUNNER_TEMP/code"
mkdir -p "$out"
tree() { git -C "$root" rev-parse "$1:doc/testing/safari-142"; }
if [ "$n" = 1 ]; then
  tree HEAD > "$last"; rev=HEAD
else
  wait_s=${ROUND_WAIT_SECONDS:-300}
  case "$wait_s" in ''|*[!0-9]*) echo "bad ROUND_WAIT_SECONDS: $wait_s"; exit 1;; esac
  if [ "${#wait_s}" -gt 4 ] || [ "$((10#$wait_s))" -gt 1500 ]; then
    echo "bad ROUND_WAIT_SECONDS: $wait_s"
    exit 1
  fi
  end=$((SECONDS + 10#$wait_s)); rev=FETCH_HEAD
  while :; do
    git -C "$root" fetch -q --depth 1 origin "$GITHUB_REF_NAME" && [ "$(tree FETCH_HEAD)" != "$(cat "$last")" ] && break
    [ "$SECONDS" -ge "$end" ] && { echo "nothing new after ${wait_s} s; round $n tested nothing"; exit 1; }
    sleep 10
  done
  tree FETCH_HEAD > "$last"
fi
rm -rf "$code_dir"; mkdir -p "$code_dir"
rm -f "$out/result.json"
git -C "$root" archive "$rev" doc/testing/safari-142 | tar -x -C "$code_dir" || exit 1
cd "$code_dir/doc/testing/safari-142" || exit 1
git -C "$root" log -1 --oneline "$rev"
[ -f stop-rounds ] && { echo "stop-rounds found; round $n tested nothing"; exit 1; }
bash "run-$kind.sh" "$RUNNER_TEMP/portal" "$out" 2>&1 | tee "$out/log.txt"
rc=${PIPESTATUS[0]}
if [ "$rc" -ne 0 ]; then
  exit "$rc"
fi
python3 -c 'import json, sys; d = json.load(open(sys.argv[1], encoding="utf-8")); steps = d.get("steps") if isinstance(d, dict) else None; sys.exit(0 if isinstance(steps, list) and len(steps) > 0 and all(isinstance(s, dict) and s.get("result") == "PASS" for s in steps) else 1)' "$out/result.json" 2>/dev/null || { echo "round $n tested nothing (no passing steps in result.json)"; exit 1; }
