#!/usr/bin/env bash
# Checks PDF to LaTeX in a built app image, without starting the app or
# touching anything else:
#
#   bash services/web/modules/conversion-pilot/test/sandbox/check-image.sh IMAGE
#
# First the worker's tests, with the image's own programs. Then one conversion
# with the limits that services/clsi/app/js/PdfToLatexSandbox.js sets.
set -euo pipefail
image=$1
repo=$(cd "$(dirname "$0")/../../../../../.." && pwd)
module=/overleaf/services/web/modules/conversion-pilot
files=$(mktemp -d)
trap 'rm -r -- "$files"' EXIT

docker run --rm --network none --entrypoint /usr/bin/python3 \
  -v "$repo:/repo:ro" --tmpfs /tmp:rw,size=2g --tmpfs /root:rw,size=256m \
  "$image" -B /repo/services/web/modules/conversion-pilot/worker/test_convert.py

convert() {
  docker run --rm -i --entrypoint /usr/bin/python3 --network none --ipc none --read-only \
    --user 65534:65534 --cap-drop ALL --security-opt no-new-privileges \
    --security-opt "seccomp=$repo/services/clsi/seccomp/clsi-profile.json" \
    --memory 1536m --memory-swap 1536m --cpus 2 --pids-limit 64 \
    --tmpfs /work:rw,noexec,nosuid,nodev,mode=1777,size=768m --workdir /work \
    -e HOME=/work -e TMPDIR=/work -e TEXMFVAR=/work/texmf-var -e NODE_OPTIONS= -e LANG=C.UTF-8 \
    "$image" -I -B "$module/worker/convert.py" --input-bytes "$(stat -c %s "$1")" --seconds 120 < "$1"
}

python3 "$repo/services/web/modules/conversion-pilot/test/sandbox/make_files.py" "$files" > /dev/null
convert "$files/good.pdf" > "$files/answer"
grep -aq '"ok": true' "$files/answer"
echo "ok: an ordinary PDF converts under the server's limits"
if convert "$files/password.pdf" > "$files/answer"; then exit 1; fi
grep -aq '"code": "encrypted"' "$files/answer"
echo "ok: a protected PDF is refused with its reason"
