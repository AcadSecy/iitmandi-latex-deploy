# Running the deploy interruption drill

Results and what they mean are in
[../deploy-interruption-119.md](../deploy-interruption-119.md). Run this only
on a disposable stack. The scripts refuse a `DRILL_NAME` that does not start
with `wf-`, so they cannot reach the live `iitmandi-latex*` containers. The
stack publishes only `127.0.0.1:18119`.

## Set up

On the server, as the deploy user, in an empty directory (`$ROOT`):

1. Copy every file in this folder, and `deploy.py`, `server.env` and
   `mongodb-init-replica-set.js` from `deploy/server/`. Write `.env`:

   ```
   LATEX_IMAGE=<the image to start from>
   DRILL_NAME=wf-<name>
   DRILL_ROOT=<$ROOT>
   ```

   and `secrets.env` with freshly generated `OVERLEAF_SESSION_SECRET` and
   `OVERLEAF_INVITE_TOKEN_SECRET` (`openssl rand -hex 32`, mode 0600).
   Create `sock/`, `secrets/` (mode 0700) and `data/app/` owned by uid 33
   (www-data), for example
   `docker run --rm -v $ROOT/data:/d redis:7.4-alpine sh -c 'mkdir -p /d/app && chown 33:33 /d/app && chmod 775 /d/app'`.
2. `docker compose up -d dind`, then load the compile image into the private
   daemon and start the rest:

   ```
   docker save iitmandi/texlive-pi:2026.1 | docker exec -i wf-<name>-dind docker -H unix:///sock/docker.sock load
   docker compose up -d
   ```

   Loading took about five minutes on the Institute server. The app answers
   `http://127.0.0.1:18119/status` about a minute after it starts.
3. Write `secrets/accounts` (mode 0600) with two lines `email password`,
   passwords generated with `openssl rand -hex 16`, and register them:

   ```
   docker cp create-users.mjs wf-<name>-app:/tmp/create-users.mjs
   docker exec -i -w /overleaf/services/web wf-<name>-app node /tmp/create-users.mjs < secrets/accounts
   ```

   It prints the addresses only.
4. Build the browser image (no build context needed):
   `docker build -t wf-<name>/pw:1.52 - < playwright.Dockerfile`

## Run

A full run, about five to eight minutes:

```
bash run-drill.sh <image to deploy> <label>
python3 timeline.py out/<label>
```

1. The browser driver (`drill.py` in the Playwright container) signs the
   first account in and creates a project; `run-drill.sh` adds the second
   account as a collaborator directly in the drill's MongoDB. Its `main.tex`
   pauses 50 seconds in TeX while it contains `DRILL-COMPILE` and not
   `RECOVERED`.
2. Both open it. A types `A-ACKED-1 DRILL-COMPILE` and B types `B-ACKED-1`;
   each marker must appear in the other browser (acknowledged by the server).
3. B goes offline (browser offline and its WebSocket closed) and types
   `B-UNSAVED-1`, which cannot reach the server.
4. A starts a compile and the driver writes `out/<label>/go`; the host then
   replaces the app container with `drill-deploy.py`, which uses `deploy.py`'s
   own `.env` writing and `docker compose up -d --remove-orphans`. A keeps the
   compile running until Docker's kill event for the old container.
5. From the kill, A types a token (`t001`, `t002`, ...) every 0.3 seconds for
   up to 40 seconds and reloads every 5 seconds when the page is not the
   editor. B comes back online 3 seconds into the outage. Both are observed
   once a second, with screenshots.
6. After recovery A types `RECOVERED`, then A and B press Recompile until a
   PDF arrives. The ZIP, both editors and the PDF are compared with what was
   typed.

Host observers write, per run: `probe.jsonl` (`/status` and `/login` through
the front proxy, four times a second), `docker-events.txt`, `mongo.jsonl`
(the MongoDB copy of `main.tex` each second), `compile-containers.txt`,
`clsi-probe.txt` (whether the compile service inside the app answers),
`app-stdout-old.txt`/`-new.txt` and `app-logs-old.txt`/`-new.txt`,
`deploy.txt`. The driver writes `events.jsonl`, `driver.log`, `shots/`,
`video/`, `final.zip`, `final.pdf` and `final-editors.json`.

The same replacement with nobody connected:

```
bash quiet.sh <image to deploy> <label>
```

## Tear down

`docker compose down -v`, then remove `$ROOT` (the run folders and `data/`
contain files owned by root and www-data; remove them from a container, for
example `docker run --rm -v $ROOT:/d redis:7.4-alpine rm -rf /d/data /d/out`).
