#!/bin/sh
# Checks that the server image's nginx sends Strict-Transport-Security only
# for requests a proxy received over HTTPS (X-Forwarded-Proto: https), and only
# when OVERLEAF_BEHIND_PROXY=true. Runs the image's own init script and nginx,
# with nothing else started. Needs Docker.
#
#   sh server-ce/nginx/check-hsts.sh IMAGE
set -eu

image=${1:?usage: check-hsts.sh IMAGE}
hsts='max-age=31536000'

# Prints "<path> <X-Forwarded-Proto> <status> <Strict-Transport-Security>" per
# request, "none" for no forwarded scheme and "-" for no header. nginx answers
# /health_check itself with 404; /img/1p.gif is a static file in a location
# that sets "expires". The status shows that nginx answered at all.
headers() {
  docker run --rm --entrypoint /bin/sh -e OVERLEAF_BEHIND_PROXY="$1" "$image" -c '
    set -e
    # No init system runs here: skip the reload at the end of the init script
    mkdir -p /tmp/stub
    printf "#!/bin/sh\nexit 0\n" > /tmp/stub/service
    chmod +x /tmp/stub/service
    PATH="/tmp/stub:$PATH" /etc/my_init.d/200_nginx_config_template.sh > /dev/null
    nginx &
    for i in $(seq 1 20); do
      curl -s -o /dev/null http://127.0.0.1/health_check && break
      sleep 0.5
    done
    for path in /health_check /img/1p.gif; do
      for proto in https http none; do
        if [ "$proto" = none ]; then set --; else set -- -H "X-Forwarded-Proto: $proto"; fi
        response=$(curl -s -o /dev/null -D - "$@" "http://127.0.0.1$path" | tr -d "\r")
        status=$(printf "%s\n" "$response" | sed -n "1s|^HTTP/[0-9.]* \([0-9]*\).*|\1|p")
        value=$(printf "%s\n" "$response" | sed -n "s/^[Ss]trict-[Tt]ransport-[Ss]ecurity: //p")
        echo "$path $proto ${status:--} ${value:--}"
      done
    done
  '
}

status=0
check() {
  got=$(headers "$1") || true
  if [ "$got" = "$2" ]; then
    echo "ok: OVERLEAF_BEHIND_PROXY='$1'"
  else
    echo "FAILED: OVERLEAF_BEHIND_PROXY='$1', expected:"
    printf '%s\n' "$2" | sed 's/^/  /'
    echo "got:"
    status=1
  fi
  printf '%s\n' "$got" | sed 's/^/  /'
}

check true "/health_check https 404 $hsts
/health_check http 404 -
/health_check none 404 -
/img/1p.gif https 200 $hsts
/img/1p.gif http 200 -
/img/1p.gif none 200 -"

off="/health_check https 404 -
/health_check http 404 -
/health_check none 404 -
/img/1p.gif https 200 -
/img/1p.gif http 200 -
/img/1p.gif none 200 -"
check false "$off"
check '' "$off"

exit "$status"
