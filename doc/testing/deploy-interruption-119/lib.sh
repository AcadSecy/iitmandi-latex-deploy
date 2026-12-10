# Shared settings and observers for run-drill.sh and quiet.sh. Sourced, not run.
# R is the drill folder (DRILL_ROOT); NAME comes from its .env and must start
# with wf-, so nothing here can reach the live iitmandi-latex containers.
R=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
NAME=$(sed -n 's/^DRILL_NAME=//p' "$R/.env")
case "$NAME" in
  wf-*) ;;
  *) echo "DRILL_NAME in $R/.env must start with wf-" >&2; exit 1 ;;
esac
APP=$NAME-app
URL=http://127.0.0.1:18119

stamp() { date +%s.%N | cut -c1-14; }

# Background observers, all writing to $O. Usage: start_watchers [project-id]
start_watchers() {
  local project=${1:-}
  # 1. Availability through the front proxy, 4 per second: /status (what
  #    deploy.py waits for) and /login (what a browser gets for a page).
  URL=$URL python3 -u - > "$O/probe.jsonl" 2>&1 <<'PY' &
import json, os, time, urllib.request, urllib.error
URL = os.environ["URL"]
def get(path):
    try:
        with urllib.request.urlopen(URL + path, timeout=2) as r:
            return r.status, r.read(4000).decode(errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(4000).decode(errors="replace")
    except Exception as e:
        return 0, type(e).__name__
while True:
    t = time.time()
    s, sb = get("/status")
    l, lb = get("/login")
    page = ("maintenance" if "maintenance" in lb.lower() else "login" if l == 200 else
            "bad_gateway" if "Bad Gateway" in lb else lb[:40] if l == 0 else "other")
    print(json.dumps({"t": round(t, 3), "status": s, "status_body": sb.strip()[:30], "login": l,
                      "login_page": page, "ms": round((time.time() - t) * 1000)}))
    time.sleep(max(0, 0.25 - (time.time() - t)))
PY
  echo $! >> "$O/pids"
  # 2. Container lifecycle events of the drill project (no exec noise).
  docker events --filter "label=com.docker.compose.project=$NAME" --filter type=container \
    --filter event=create --filter event=start --filter event=kill --filter event=stop --filter event=die \
    --filter event=destroy --filter event=health_status --filter event=restart \
    --format '{{.TimeNano}} {{.Action}} {{.Actor.Attributes.name}} {{.Actor.Attributes.image}} {{.Actor.Attributes.exitCode}} {{.Actor.Attributes.signal}}' \
    > "$O/docker-events.txt" 2>&1 &
  echo $! >> "$O/pids"
  # 3. MongoDB copy of main.tex once a second (only with a project).
  if [ -n "$project" ]; then
    docker exec -e PID="$project" "$NAME-mongo" mongosh --quiet sharelatex --eval '
const pid = ObjectId(process.env.PID)
while (true) {
  const doc = db.docs.findOne({project_id: pid, deleted: {$ne: true}}, {lines: 1, rev: 1})
  const text = (doc.lines || []).join("\n")
  const marks = ["A-ACKED-1", "B-ACKED-1", "B-UNSAVED-1"].filter(m => text.includes(m))
  const toks = text.match(/t\d{3}/g) || []
  print(JSON.stringify({t: Date.now() / 1000, rev: doc.rev, marks, toks: toks.length, last: toks.at(-1) || null}))
  sleep(1000)
}' > "$O/mongo.jsonl" 2>&1 &
    echo $! >> "$O/pids"
  fi
  # 4. Compile containers in the private daemon, logged when the list changes.
  ( last=""
    while true; do
      cur=$(docker exec "$NAME-dind" docker -H unix:///sock/docker.sock ps -a --format "{{.Names}} {{.State}}" 2>&1 |
            sed -E 's/project-([0-9a-f]{6})[0-9a-f]+-([0-9a-f]{6})[0-9a-f]+-[0-9a-f]+/project-\1-user-\2/' | sort)
      if [ "$cur" != "$last" ]; then echo "$(stamp) $(echo "$cur" | tr '\n' ';')"; last=$cur; fi
      sleep 1
    done ) > "$O/compile-containers.txt" 2>&1 &
  echo $! >> "$O/pids"
  # 5. Inside the app container once a second: does the compile service (CLSI)
  #    answer, and its process CPU ticks (utime, stime).
  ( while true; do
      r=$(timeout 3 docker exec "$APP" sh -c 'c=$(curl -s -o /dev/null -w "%{http_code}" --max-time 1 http://127.0.0.1:3013/status); p=$(pgrep -f "services/clsi/app.js" | head -1); s=$( [ -n "$p" ] && cut -d" " -f14,15 /proc/$p/stat); echo "$c ${p:-none} ${s:-}"' 2>/dev/null || echo "noexec")
      echo "$(stamp) $r"
      sleep 1
    done ) > "$O/clsi-probe.txt" 2>&1 &
  echo $! >> "$O/pids"
}

# Follow the current app container's stdout and service logs until it stops.
# Usage: tail_app old|new
tail_app() {
  docker logs -f -t "$APP" > "$O/app-stdout-$1.txt" 2>&1 &
  echo $! >> "$O/pids"
  docker exec "$APP" sh -c 'tail -n0 -F /var/log/overleaf/web.log /var/log/overleaf/real-time.log /var/log/overleaf/document-updater.log /var/log/overleaf/clsi.log /var/log/overleaf/project-history.log 2>/dev/null' \
    > "$O/app-logs-$1.txt" 2>&1 &
  echo $! >> "$O/pids"
}

# Replace the app container the deploy.py way and log every line with a time.
# Usage: deploy_to <image>
deploy_to() {
  (cd "$R" && python3 -u drill-deploy.py "$1") 2>&1 |
    while IFS= read -r l; do echo "$(stamp) $l"; done >> "$O/deploy.txt"
}

# Stop the observers: host processes from $O/pids, and the loops they started
# inside the drill's app and MongoDB containers.
stop_observers() {
  local p
  for p in $(cat "$O/pids" 2>/dev/null); do
    pkill -P "$p" 2>/dev/null
    kill "$p" 2>/dev/null
  done
  docker exec "$APP" sh -c 'for p in /proc/[0-9]*; do case "$(tr "\0" " " < $p/cmdline 2>/dev/null)" in tail\ -n0\ -F*) kill ${p#/proc/};; esac; done' 2>/dev/null
  docker exec "$NAME-mongo" sh -c 'for p in /proc/[0-9]*; do case "$(tr "\0" " " < $p/cmdline 2>/dev/null)" in mongosh*) kill ${p#/proc/};; esac; done' 2>/dev/null
  sleep 1
  pgrep -u "$(id -u)" -a -f "docker (logs|exec|events).*$NAME" || echo "no drill observers left"
}
