#!/bin/bash
# Inside a drill host, as root: where the two typed edits of seed.py are, in
# MongoDB and in Redis. Prints counts only.
#   edit-places.sh E1-... E2-...
set -euo pipefail
for edit in "$@"; do
  [[ "$edit" =~ ^E[12]-[0-9TZ]+$ ]]
  mongo=$(docker exec iitmandi-latex-mongo mongosh --quiet sharelatex --eval "print(db.docs.countDocuments({lines: /$edit/}))")
  redis=0
  while read -r key; do
    found=$(docker exec iitmandi-latex-redis redis-cli --raw GET "$key" < /dev/null | grep -c "$edit" || true)
    [ "$found" = 0 ] || redis=$((redis + 1))
  done < <(docker exec iitmandi-latex-redis redis-cli --raw --scan --pattern 'doclines:*')
  echo "$(date -u +%H:%M:%SZ) ${edit%%-*}: in $mongo document(s) in MongoDB, $redis in Redis"
done
