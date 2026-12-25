#!/bin/bash
# Reboot the drill's new host through its own `systemctl reboot` and record
# what comes back: reboot-check.py inside it before and after, and /status and
# SSH as seen from outside, twice a second.
#   reboot.sh http://127.0.0.1:18024 PROJECT-ID
set -euo pipefail
URL=${1:?address of the portal}
PROJECT=${2:?id of the synthetic project}
EVIDENCE=${EVIDENCE:-/work/evidence}
OUT=/var/tmp/reboot-157
machine() { bash "$(dirname "$0")/machine.sh" "$@"; }
now() { date +%s.%N; }

machine run new-host install -d -m 700 /tmp/reboot-marker # is /tmp kept?
machine run new-host python3 /work/reboot/reboot-check.py before --out "$OUT" --project "$PROJECT"
before=$(machine boot-id new-host)

log=$(mktemp)
(while sleep 0.5; do echo "$(now) $(curl -s -o /dev/null -m 2 -w '%{http_code}' "$URL/status" || true)"; done > "$log") &
probe=$!
trap 'kill "$probe" 2> /dev/null || true' EXIT
sleep 3
asked=$(now)
machine run new-host systemctl reboot || true
ssh_up=
for _ in $(seq 1 150); do
  after=$(machine boot-id new-host 2> /dev/null) || after=
  if [ -n "$after" ] && [ "$after" != "$before" ]; then ssh_up=$(now); break; fi
  sleep 1
done
[ -n "$ssh_up" ] || { echo "the machine did not come back" >&2; exit 1; }

code=0
machine run new-host python3 /work/reboot/reboot-check.py after --out "$OUT" --compile --project "$PROJECT" || code=$?
kill "$probe" 2> /dev/null || true
machine run new-host cat "$OUT/reboot-check.md" > "$EVIDENCE/reboot-check.md"
machine run new-host cat "$OUT/before.json" > "$EVIDENCE/reboot-before.json"
machine run new-host cat "$OUT/after.json" > "$EVIDENCE/reboot-after.json"
{
  python3 - "$log" "$asked" "$ssh_up" <<'PY'
import sys
rows = [line.split() for line in open(sys.argv[1])]
rows = [(float(t), code) for t, code in (r for r in rows if len(r) == 2)]
asked, ssh_up = float(sys.argv[2]), float(sys.argv[3])
down = next((t for t, code in rows if t > asked and code != '200'), None)
up = next((t for t, code in rows if down and t > down and code == '200'), None)
print('systemctl reboot: +0.0 s')
print('/status stopped answering: ' + ('+%.1f s' % (down - asked) if down else 'never'))
print('SSH answers with a new boot id: +%.1f s' % (ssh_up - asked))
print('/status answers 200 again: ' + ('+%.1f s' % (up - asked) if up else 'not seen'))
PY
  echo "boot id before: $before"
  echo "boot id after:  $after"
  # shellcheck disable=SC2016
  machine run new-host bash -c 'echo "kernel $(uname -r); $(systemd-analyze | head -n 1)"; journalctl --list-boots --no-pager; if [ -e /tmp/reboot-marker ]; then echo "/tmp was kept"; else echo "/tmp was emptied"; fi'
} | tee "$EVIDENCE/reboot-outside.txt"
exit "$code"
