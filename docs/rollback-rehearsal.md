# Image and configuration rollback rehearsal

Refs #113. Run on 7 December 2026 (times UTC) on the Institute host, in a
disposable stack. The live containers, their data, the deploy timer and
`/srv/iitmandi-latex` were not touched.

## Versions

| Role | Commit | Image digest |
| --- | --- | --- |
| Recorded release (previous) | `068f05a8fc` | `sha256:78ad6ecf5e64…` |
| Candidate | `013c3b7d01` | `sha256:c1085c823661…` |

This is the pair the live server records today: its `last-success.json`
names `013c3b7d01` as running and `068f05a8fc` as the previous image. Both
images name the same compile image,
`iitmandi-latex-server-base@sha256:187c816413c0…`, and the only
configuration difference is the DCS password-reset link added to
`server.env` by #89. The rehearsal's deployed `server.env` and
`docker-compose.yml` have the same SHA-256 as the live files, and the
`server.env` restored by the rollbacks matches the live recorded backup.

## Setup

`deploy.py` fixes the container name `iitmandi-latex`, the Compose project,
`http://127.0.0.1:8080/status` and the compile-image tag on whichever Docker
daemon it uses. To run it unchanged, it ran inside a private Docker daemon
(`docker:27-dind`, 6 CPUs, 18 GiB, Unix socket only), with its root
directory set to `/drill/iitmandi-latex`. Installation steps 2 to 4 of the
[server README](../deploy/server/README.md) were followed from the
`068f05a8fc` sources: its Compose file and `server.env`, new secrets, the
directory from `deploy/pi/ldap-users.sh` (one allowed user, one user not on
the allowlist), a loopback site URL and a hand-made
`docker-compose.override.yml`. The browser was headless Chromium
(Playwright 1.52) in the same network namespace.

## Steps and timings

| Step | Command | Total | `/status` unavailable |
| --- | --- | --- | --- |
| Install recorded release | `deploy.py --commit 068f05a8fc…` | 284 s (images already pulled) | first start |
| Deploy candidate | `deploy.py --commit 013c3b7d01…` | 349 s (202 s pull and checkout) | 142 s |
| Hand edit after the deploy | change the override, `docker compose up -d` | 217 s | 163 s |
| Rollback A, README "Operations" | restore the recorded backup and compile alias, `docker compose up -d` | 192 s | 162 s |
| Timer poll after rollback A | `deploy.py` | 119 s | 63 s |
| Rollback B, as proposed in #212 | `deploy.py --commit 068f05a8fc…` | 87 s | 33 s |
| Rollback B without network | the same, Docker network disconnected | 0.2 s, refused | none |

During rollback A, the private daemon took 124 s to remove the old app
container. In the other four replacements it took 2 to 16 s, so most of the
162 s was this stack's storage, not the procedure. The app itself took 28 to
143 s from container start to `/status` in the replacements (260 s for the
first start on an empty database), while other stacks kept the host busy
(load average 27 when sampled).

## Checks after each rollback

In the browser, as the LDAP user, on a project made under the recorded
release and edited under the candidate:

| Check | After A | After B |
| --- | --- | --- |
| Login on the login page | pass, 2.0 s | pass, 1.8 s |
| Project open from the list, earlier lines present | pass, 5.1 s | pass, 5.3 s |
| Save: type a line, reload, line present | pass, 9.3 s | pass, 9.2 s |
| Compile: PDF shows the new line | pass, 80.9 s (first compile after the restart) | pass, 5.5 s |
| Project made under the candidate opens | pass, 4.2 s | pass, 4.2 s |

`deploy/pi/smoke-test.py` (example project, compile, PDF and zip downloads,
sandbox probe, XeLaTeX switch, LDAP login, wrong password and non-allowlisted
user refused) printed 16 `ok` lines and `all good` after each rollback. After
rollback B no service log had an error-level line.

Configuration after rollback A: `server.env` was byte-identical to the
`068f05a8fc` file and the login page no longer showed the DCS link, which the
candidate showed. Rollback B changed only `.env` and `server.env`.

## Database compatibility

- Both images ship the same 185 migration files. MongoDB recorded the same
  84 executed migrations before the deployment, under the candidate and
  after both rollbacks.
- MongoDB 8.0.38 with feature compatibility version 8.0 and Redis 7.4
  throughout. Neither release changes the database images.
- Lines typed, projects made and history written under the candidate opened,
  saved and compiled under the recorded release.

So this pair can be rolled back by image. A pair that adds a migration or
changes the MongoDB image cannot: the older image keeps the newer schema or
feature compatibility version. The README's rollback limits give the check.

## Findings

1. Rollback A reverts hand edits. The override edited after the candidate
   deployment went back to its earlier content in the running app; a file
   added after the deployment was left in place. On the live server,
   `docker-compose.override.yml` changed and `origin-http.conf` was added on
   2 December, after the recorded backup of 26 November (compared by SHA-256
   only), so a full restore there today would put back the 26 November
   override.
2. Rollback A leaves `deployed-commit` and `last-success.json` naming the
   candidate. The next `deploy.py` run reinstalled the `staging` head in
   119 s. Rollback B recorded the rollback correctly.
3. Rollback B needs ghcr.io and GitHub. Offline it stopped at
   `docker manifest inspect` with "candidate image has not been published",
   although the image was on the host, and changed nothing.
4. `last-success.json` does not record the previous compile image. Here it
   was taken from the previous image's `org.iitmandi.compile-image` label.
5. `/status` answered before the compile service. Compiles failed with
   "failed to make request to CLSI" (connection refused on port 3013) for
   37 to 42 s after a restart under load, and the compile service answered
   4 to 14 s after `/status` in the three later replacements.
   `deploy.py`'s readiness test does not cover compiling.
