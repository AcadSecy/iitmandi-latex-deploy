# Running the Redis restart drill

Results and what they mean are in [../redis-restart-159.md](../redis-restart-159.md).
Run this only on a disposable stack. The scripts refuse container names that do
not start with `wf-`, so they cannot reach the live `iitmandi-latex*` containers.

On the server, as the deploy user, in an empty directory (`$ROOT`):

1. Copy `compose.yml`, `drill.env` and `create-user.mjs` from this folder, and
   `server.env` and `mongodb-init-replica-set.js` from `deploy/server/`.
   Write `.env` with `DRILL_ROOT=$ROOT` and `LATEX_IMAGE=` the image under
   test, and `secrets.env` with freshly generated `OVERLEAF_SESSION_SECRET`
   and `OVERLEAF_INVITE_TOKEN_SECRET` (for example `openssl rand -hex 32`).
   Create `app/` owned by uid 33 (www-data) and `sock/`.
2. `docker compose up -d`, then load the compile image into the private
   daemon, for example `docker save iitmandi/texlive-pi:2026.1 | docker exec -i
   wf-redis-drill-dind docker -H unix:///sock/docker.sock load`.
3. Create two test users with generated passwords (for example
   `openssl rand -hex 16`): write `creds/creds` (mode 0600, directory 0700)
   with two lines `email password`, then

   ```
   docker cp create-user.mjs wf-redis-drill-app:/tmp/create-user.mjs
   docker exec -i -w /overleaf/services/web wf-redis-drill-app node /tmp/create-user.mjs < creds/creds
   ```

   It prints the addresses only. It must run from `/overleaf/services/web`,
   where the web settings are found.
4. Install the Playwright package for the browser container once:

   ```
   docker run --rm --user $(id -u):$(id -g) -e HOME=/tmp -v $ROOT/pylib:/pylib \
     mcr.microsoft.com/playwright/python:v1.52.0-noble \
     pip install --quiet --target /pylib playwright==1.52.0
   ```
5. Put `drill-host.py` and `drill-ui.py` in `$ROOT/drill/` and run, one at a time:

   ```
   python3 drill/drill-host.py restart          # clean shutdown, started again at once
   python3 drill/drill-host.py kill             # SIGKILL, started again at once
   python3 drill/drill-host.py outage 60        # SIGKILL, down 60 seconds
   python3 drill/drill-host.py docker-restart   # docker restart, Docker's own time included
   ```

   Each run takes four to six minutes and writes `out/<scenario>/`:
   `host.json` (Redis timings, health-check timeline, key counts, service
   restarts, new error log entries, summary), `ui-result.json` (hashes and
   content checks), `queue-poll.json` (every compile queue status request),
   `ui-states.json` (what each editor showed), `compiles.json`, screenshots.
6. `docker compose down -v` and remove `$ROOT` when finished.
