#!/bin/sh
# Checks what the server image's nginx answers while the app is not there: a
# page that loads itself again, JSON for scripts, and no reload after a form was
# sent. An answer of the app itself must pass unchanged. Runs the image's own
# init script and nginx, with nothing else started. Needs Docker.
#
#   sh server-ce/nginx/check-updating.sh IMAGE
set -eu

image=${1:?usage: check-updating.sh IMAGE}

got=$(docker run --rm --entrypoint /bin/sh -e OVERLEAF_BEHIND_PROXY=true "$image" -c '
  set -e
  # No init system runs here: skip the reload at the end of the init script
  mkdir -p /tmp/stub
  printf "#!/bin/sh\nexit 0\n" > /tmp/stub/service
  chmod +x /tmp/stub/service
  PATH="/tmp/stub:$PATH" /etc/my_init.d/200_nginx_config_template.sh > /dev/null
  nginx 2> /dev/null &
  for i in $(seq 1 20); do
    curl -s -o /dev/null http://127.0.0.1/health_check && break
    sleep 0.5
  done
  # Prints "<name> <status> <type> <Retry-After> <reloads itself: 0 or 1>"
  ask() {
    name=$1
    shift
    code=$(curl -s -o /tmp/body -D /tmp/head -w "%{http_code} %{content_type}" "$@")
    retry=$(tr -d "\r" < /tmp/head | sed -n "s/^[Rr]etry-[Aa]fter: //p")
    echo "$name $code ${retry:--} $(grep -c "http-equiv=.refresh" /tmp/body || true)"
  }
  ask page http://127.0.0.1/project
  ask script -H "Accept: application/json" http://127.0.0.1/user/projects
  ask script-post -H "Accept: application/json" -d a=1 http://127.0.0.1/login
  ask form -H "Accept: text/html" -d a=1 http://127.0.0.1/login
  ask file http://127.0.0.1/updating.html
  ask editor http://127.0.0.1/socket.io/1/
  node -e "require(\"http\").createServer((q, r) => { r.writeHead(503, { \"Content-Type\": \"text/plain\" }); r.end() }).listen(4000, \"127.0.0.1\")" &
  sleep 2
  ask app http://127.0.0.1/project
')

expected='page 503 text/html 15 1
script 503 application/json 15 0
script-post 503 application/json 15 0
form 503 text/html 15 0
file 404 text/html - 0
editor 502 text/html - 0
app 503 text/plain - 0'

if [ "$got" = "$expected" ]; then
  echo 'ok: the page while the app starts'
else
  printf 'FAILED, expected:\n%s\ngot:\n' "$expected"
fi
printf '%s\n' "$got"
[ "$got" = "$expected" ]
