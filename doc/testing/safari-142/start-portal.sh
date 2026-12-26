#!/bin/bash
# Start a throwaway portal from a released image on an Intel Mac, for the Safari
# checks (#142, #104). Used by .github/workflows/safari.yml.
#
#   bash start-portal.sh IMAGE WORK-DIRECTORY
#
# The same compose file, settings and compile sandbox as the server
# (deploy/server), with a local account instead of the directory. It answers
# only on http://127.0.0.1:8080. WORK-DIRECTORY gets account.txt (address and
# password of the test account, made for this run) and versions.txt.
set -euo pipefail

IMAGE=${1:?usage: start-portal.sh IMAGE WORK-DIRECTORY}
WORK=${2:?usage: start-portal.sh IMAGE WORK-DIRECTORY}
HERE=$(cd "$(dirname "$0")" && pwd)
SERVER=$(cd "$HERE/../../../deploy/server" && pwd)
VM=portal
mkdir -p "$WORK"

in_vm() { limactl shell --workdir "$SERVER" "$VM" sudo "$@"; }
say() { echo "[$((SECONDS / 60)) min] $*"; }
report_host() {
  echo "Host: ncpu=$(sysctl -n hw.ncpu 2>/dev/null || echo '?') mem=$(sysctl -n hw.memsize 2>/dev/null || echo '?') load=$(sysctl -n vm.loadavg 2>/dev/null || echo '?')"
  vm_stat 2>/dev/null | head -n 10 || true
  df -h / /System/Volumes/Data 2>/dev/null || true
}
report_vm() {
  echo "VM: nproc=$(in_vm nproc 2>/dev/null || echo '?') load=$(in_vm cat /proc/loadavg 2>/dev/null || echo '?')"
  in_vm free -h || true
  in_vm docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}' || true
}

report_host
say "start the Linux machine"
limactl start --name "$VM" --tty=false --timeout 8m "$HERE/portal-vm.yaml"
in_vm uname -r
in_vm docker version --format 'Docker {{.Server.Version}}'

say "pull $IMAGE"
in_vm docker pull -q "$IMAGE"
say "pulled"
# The image names the one it compiles in; their layers are the same
base=$(in_vm docker image inspect --format '{{index .Config.Labels "org.iitmandi.compile-image"}}' "$IMAGE")
in_vm docker pull -q "$base"
in_vm docker tag "$base" "$(sed -n 's/^TEX_LIVE_DOCKER_IMAGE=//p' "$SERVER/server.env")"
in_vm df -h /

(
  umask 077
  printf 'OVERLEAF_INVITE_TOKEN_SECRET=%s\nOVERLEAF_SESSION_SECRET=%s\n' \
    "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > "$SERVER/secrets.env"
  printf 'EXTERNAL_AUTH=none\n' > "$SERVER/site-url.env"
  printf '%s %s\n' safari@iitmandi-latex.test "$(openssl rand -hex 12)" > "$WORK/account.txt"
)
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  echo "::add-mask::$(cut -d' ' -f2 "$WORK/account.txt")"
fi

say "start the portal"
in_vm env LATEX_IMAGE="$IMAGE" LATEX_DATA=/srv/portal LATEX_PORT=127.0.0.1:8080 LATEX_APP_CPUS=2 \
  docker compose up -d --quiet-pull sharelatex
for _ in $(seq 1 60); do
  curl -fsS -m 5 -o /dev/null http://127.0.0.1:8080/status 2> /dev/null && break
  sleep 5
done
if ! curl -fsS -m 10 http://127.0.0.1:8080/status; then
  in_vm docker ps -a
  in_vm docker logs --tail 100 iitmandi-latex
  exit 1
fi
echo
in_vm docker cp "$HERE/../redis-restart-159/create-user.mjs" iitmandi-latex:/tmp/create-user.mjs
in_vm docker exec -i -w /overleaf/services/web iitmandi-latex node /tmp/create-user.mjs < "$WORK/account.txt"

{
  echo "Image: $IMAGE"
  echo "Image digest: $(in_vm docker image inspect --format '{{index .RepoDigests 0}}' "$IMAGE")"
  echo "Compile image: $base"
  echo "macOS: $(sw_vers -productVersion) ($(sw_vers -buildVersion)), $(uname -m)"
  echo "Safari: $(defaults read /Applications/Safari.app/Contents/Info CFBundleShortVersionString) ($(defaults read /Applications/Safari.app/Contents/Info CFBundleVersion))"
} | tee "$WORK/versions.txt"
say "wait for the portal to settle"
for _ in $(seq 1 24); do
  load=$(in_vm awk '{print $1}' /proc/loadavg 2>/dev/null || true)
  say "vm load ${load:-?}"
  LC_ALL=C awk -v l="$load" 'BEGIN { exit !(l ~ /^[0-9]+([.][0-9]+)?$/ && (l + 0) < 1.5) }' && break
  sleep 5
done
report_host
report_vm
say "ready"
