# GitHub sync pilot kit (#50)

This folder prepares the remaining acceptance for #50: a disposable GitHub App, a disposable stack to test it on, and mocked browser checks that run without GitHub. It never touches the Institute deployment. The stack has its own database and listens on `127.0.0.1` only.

| File | Purpose |
| --- | --- |
| `github-app-manifest.json` | GitHub App manifest for the pilot. The name is a placeholder. |
| `github-app-pilot.py` | `check` validates the manifest against the stack, `page` writes the registration page, `convert` stores the app credentials after registration. |
| `compose.yml` | Disposable stack: project `wf-p50`, port 18050 on `127.0.0.1`, `wf-p50` volumes and network. |
| `compose.mock.yml` | Overlay that points `github.com` and `api.github.com` at `mock-github.py` inside the stack network. |
| `compose.source.yml` | Overlay that mounts the module's backend sources from a checkout over the published image. |
| `mock-github.py` | Stand-in for the GitHub endpoints the module calls. Repositories are real bare Git repositories. |
| `e2e-mock.cjs`, `run-mock-checks.sh` | Headless browser checks against the mock. The run tears the stack down at the end. |
| `seed/` | Synthetic LaTeX for the disposable repository. |

Generated files (`stack-secrets.env`, `github-app.env`, `github-app.json`, `register-app.html`, `.register-state`, `certs/`, `out/`) are ignored by Git. `stack-secrets.env` and `github-app.env` hold secrets.

## The disposable GitHub App

The module uses the web authorization flow that GitHub Apps share with OAuth Apps: `/login/oauth/authorize` with the client ID, a code exchange, and `DELETE /applications/{client_id}/token` on disconnect. A GitHub App's permissions and the repositories it is installed on decide what a user token can reach, so the pilot can be limited to one repository. GitHub's documentation says GitHub Apps support only the `offline_access` scope; the module still sends `read:org,repo,workflow`, and the app's permissions apply regardless (step L1 records how GitHub treats it).

```json
{
  "name": "iitmandi-latex-pilot-CHANGEME",
  "url": "https://github.com/AcadSecy/iitmandi-latex-deploy/issues/50",
  "description": "Disposable test app for the GitHub sync pilot of the IIT Mandi LaTeX platform. Delete it after the test.",
  "public": false,
  "redirect_url": "http://127.0.0.1:18050/github-app-created",
  "callback_urls": ["http://127.0.0.1:18050/user/github-sync/oauth2/callback"],
  "setup_url": "http://127.0.0.1:18050/user/settings",
  "setup_on_update": false,
  "request_oauth_on_install": false,
  "default_permissions": { "contents": "write", "metadata": "read" },
  "default_events": []
}
```

| Field | Choice and reason |
| --- | --- |
| `name` | Must be unique on GitHub and at most 34 characters. `page --name` replaces the placeholder. |
| `public` | `false`: only the owning account can install the app. |
| `callback_urls` | GitHub accepts only an exact match. The module builds its callback from the site URL plus `/user/github-sync/oauth2/callback`, and the stack's site URL is `http://127.0.0.1:18050`. Open the stack at exactly that address through the SSH tunnel, not `localhost`. `check` and `page` refuse a manifest that differs from `compose.yml`. |
| `redirect_url` | GitHub sends the one-time registration code here. The stack answers "not found" at this path, so the code stays in the address bar for `convert`. |
| `setup_url` | After installation GitHub returns to the stack's settings page, where the account is linked. |
| `request_oauth_on_install` | `false`: users link from the settings page, which carries the module's CSRF state. |
| `default_permissions` | Contents read and write for import, pull and push. Metadata read is mandatory. |
| `default_events` | None. The module uses no webhook, so the manifest has no `hook_attributes`. If GitHub's confirmation page insists on a webhook URL, add `"hook_attributes": {"url": "https://example.com/unused", "active": false}`; `check` accepts only an inactive hook. |

What each module call needs, from GitHub's "Permissions required for GitHub Apps" table:

| Module call | GitHub endpoint | Permission |
| --- | --- | --- |
| Import list | `GET /user/repos` | Metadata read (user tokens only) |
| Write-access check | `GET /repos/{owner}/{repo}` | Metadata read |
| Import, pull, compare | `zipball`, `contents`, `compare`, `git/trees`, `git/commits` reads | Contents read |
| Push and merge | `git/blobs`, `git/trees`, `git/commits`, `git/refs`, `merges` writes | Contents write |
| Export (create repository) | `POST /user/repos`, `POST /orgs/{org}/repos` | Administration write and Repository creation: not requested |

GitHub lists Workflows write as an additional permission for creating and updating references. GitHub applies it when a change touches files under `.github/workflows/`; the pilot repository has none. If step U1 is refused with a permission error, record the message rather than adding the permission.

Not requested, with the effect on the pilot:

- **Administration.** Export needs it. With the pilot app, export shows "Please check that you have permission to create the repository." and creates nothing (mock check E0, browser step E0).
- **Workflows.** See above.
- **Organization members.** The export form lists organizations through GraphQL. Without this permission the form may also show "Something went wrong"; the form still submits.
- **Webhooks, events, a private key.** `convert` stores only the client ID and secret. The private key and webhook secret from the registration reply are not written anywhere.

New GitHub Apps expire user tokens after eight hours by default. Keep that on. The module keeps only the access token, not the refresh token, so after expiry the account shows as not linked and the user links again (browser step R5). No long-lived credential stays on the server.

The pilot app should belong to a personal account or a test organization that holds nothing else. Do not register it under AcadSecy and do not install it on any other repository.

## Token exchange fix

github.com answers `POST /login/oauth/access_token` form-encoded unless the request says `Accept: application/json`. The module sent GitHub's REST media type, `application/vnd.github+json`, and parsed the reply as JSON, so linking a real account failed with "Failed to obtain access token". A request on 7 December 2026 with a made-up client ID got `text/plain` for the REST media type and `application/json` for `application/json`. The exchange now sends `Accept: application/json`. Unit test: `GitHubApiClient.test.mjs`. The mock reproduces both replies (`STRICT=1`, the default).

## Mocked checks

Run on the Docker host from this folder (6 CPUs for the web container, 4 for the browser):

```sh
# the published image (commit 013c3b7d01), which predates the token exchange fix
MODE=link-only EXPECT_LINK=fail ./run-mock-checks.sh
# the same image with this branch's module sources mounted
GITHUB_SYNC_SRC=$PWD/../../../services/web/modules/github-sync/app/src ./run-mock-checks.sh
```

`STRICT=0` makes the mock answer the token exchange in JSON whatever the Accept header. Each check prints PASS, FAIL or FINDING. FINDING means the safety assertions held but the behaviour needs a decision; it is not counted as a pass. `out/results.json` and screenshots are written. The run creates four synthetic accounts (owner, editor, reader, outsider) with random passwords that are never printed, and counts lines with token or client-secret text in the service logs inside the web container (`/var/log/overleaf/*.log`) and in its container output. The run fails if `web.log` is empty, because the count would then prove nothing.

Results of the 7 December 2026 runs are in [github-sync-50.md](../github-sync-50.md#pilot-preparation).

What the mock does not show: GitHub's consent and installation pages, the real permission errors, token expiry, rate limits, and garbage collection of force-pushed commits. Those are the browser steps below.

## Registering the app (a person only)

These steps need someone signed in to GitHub. Run the shell commands on the Docker host unless the step says laptop.

1. Laptop: open a tunnel with `ssh -N -L 18050:127.0.0.1:18050 iitmandi-latex-server`.
2. Host: copy this folder from a checkout of the branch that contains it. Then run `./make-stack-secrets.sh` and `python3 github-app-pilot.py check`.
3. GitHub: create a new **private** repository for the test, for example `latex-sync-pilot`. Add the three files from `seed/` to its default branch. Use no branch protection and no other content.
4. Host: run `python3 github-app-pilot.py page --name iitmandi-latex-pilot-<four random letters>` to write `register-app.html`. Add `--org <test-org>` to register under a test organization instead of your account. Copy the page to the laptop and open it in the browser you use for GitHub.
5. Browser: click "Continue to GitHub" and confirm on GitHub. GitHub then opens `http://127.0.0.1:18050/github-app-created?code=...`.
6. Host, within one hour: run `python3 github-app-pilot.py convert` and paste the address from step 5 (the prompt does not echo it). It writes `github-app.env` (mode 0600) and `github-app.json`, then prints the installation link.
7. Browser: open the installation link, choose **Only select repositories**, pick the test repository and install. GitHub returns to the stack's settings page.
8. Host: start the stack. Until a staging image contains the token exchange fix, mount the module sources:

   ```sh
   export GITHUB_SYNC_SRC=$PWD/../../../services/web/modules/github-sync/app/src
   docker compose -f compose.yml -f compose.source.yml up -d
   for role in owner editor reader outsider; do
     docker compose exec -T web sh -c "cd /overleaf/services/web && node modules/server-ce-scripts/scripts/create-user.mjs --email=pilot-$role@example.test"
   done
   ```

   With a newer image, set `LATEX_IMAGE` and leave out `compose.source.yml`. Open each activation link in a private window and set a throwaway password.

## Browser test plan for the real app

Use `http://127.0.0.1:18050` through the tunnel. Record a screenshot for each step marked (shot) and note the GitHub commit IDs. The IDs match the mocked checks.

### Link

- **L1** (shot). Sign in as owner, open Account settings and click **Link** under GitHub Sync. GitHub shows the app name and its repository access. Authorize it. Expected: you return to the settings page with the success message, and the widget shows **Unlink**. If GitHub shows an error about the requested scope instead, record it: that is the module's `read:org,repo,workflow` scope parameter.
- **L2**. Keep the browser's Network panel open during L1. Expected: no response body or console message contains `ghu_` or `ghr_`. The callback address contains a single-use `code`, which is expected.
- **L3**. On the host, run `docker compose exec mongo mongosh --quiet sharelatex --eval 'db.githubSyncUserCredentials.countDocuments()'`. Expected: 1.

### Import

- **I1** (shot). Open Project list > New project > Import from GitHub. Expected: only the test repository is listed, not the account's other repositories. Import it. Expected: the editor opens with `main.tex`, `sections/intro.tex` and `refs.bib`.

### Pull

- **P1** (shot). On GitHub, edit `sections/intro.tex` and commit "Remote: extend intro". In the editor, open Integrations > GitHub. Expected: the commit appears under "Recent commits in GitHub" with its author. Click **Sync**. Expected: the editor shows the new line, and GitHub has no new commit.

### Push

- **U1** (shot). Add a line to `main.tex` in the editor. Open the GitHub dialog. Expected: a commit message box appears. Type "Editor: add comment" and click **Sync**. Expected: GitHub has one new commit with that message, whose parent is the previous head. The repository's Activity page shows a push, not a force push.
- **U2**. Change `refs.bib` on GitHub and `main.tex` in the editor, then click Sync. Expected: the default branch contains both changes, the remote commit is still in its history, and the editor shows the new `refs.bib`.

### Conflict

- **C1** (shot). On GitHub, change `Title line: original` to `Title line: GitHub edit`. In the editor, change the same line to `Title line: editor edit`, then click Sync. Expected: the dialog says the changes "could not be automatically merged" and names a branch `overleaf-YYYY-MM-DD-HHMM`. The default branch is unchanged, the named branch holds the editor version, and the editor still shows the editor text.
- **C2** (shot). On GitHub, open a pull request from that branch, resolve the conflict to `Title line: merged by hand` and merge it. In the dialog, click **I have manually merged. Continue**. Expected: the editor shows the merged line and the dialog returns to the normal view. Delete the branch on GitHub. The branch name has minute resolution, so a second conflict in the same minute would collide with an undeleted branch; wait a minute before D2.

### Rewritten history (only on the test repository)

- **D1** (shot). Clone the test repository on the laptop. Run `git reset --hard HEAD~1`, commit a change to `sections/intro.tex`, then `git push --force`. Open the GitHub dialog. Expected: a warning that the default branch was force-pushed. Click Sync without editing. Expected: the editor follows GitHub, and the app writes no commit.
- **D2**. Force-push once more, then edit the same line in the editor and click Sync. Record what the app writes to the default branch before you resolve anything: commit messages, whether the branch's files changed, and whether a conflict branch is named. The code writes "restore last sync" and "replay repo changes" commits to the default branch before it merges. This is a finding for the maintainer, not a pass.

### Access in the LaTeX app

- **A1**. Share the project with editor (Can edit) and reader (Can view). Sign in as reader and open the GitHub dialog. Expected: a request to link GitHub, or "Something went wrong" if the reader is linked. The repository name never appears. Sign in as outsider. Expected: the project does not open.
- **A2** (shot). Sign in as editor, who has no GitHub link. Open the GitHub dialog. Expected: it asks to link a GitHub account and shows no repository name.
- **A3, A4** (optional). These need a second GitHub account that already exists. Do not create one. Give it read access to the test repository, link it as editor and open the dialog. Expected: a permission notice that names the project owner but not the repository. Then give it write access. Expected: editor can sync but cannot export or unlink the owner's project. Mark these "not run" if no second account exists.

### Disconnect and revocation

- **R1** (shot). As owner, open Settings, click **Unlink** and confirm. Expected: the widget shows **Link**, and the step L3 count is 0. In GitHub Settings > Applications > Authorized GitHub Apps, record whether the app is still listed. The module revokes the token, not the whole authorization.
- **R2**. Open the project's GitHub dialog. Expected: it asks to link again, and the project's link to the repository is kept.
- **R3**. Link again, then revoke the app in GitHub Settings > Applications > Authorized GitHub Apps. Expected: the settings widget and the project dialog both ask to link. No page shows token text. Link again and confirm that Sync works.
- **R4** (shot). In GitHub Settings > Applications > Installed GitHub Apps > Configure, remove the test repository from the app. Expected: the owner's dialog says the linked repository was removed or is no longer accessible and offers **Unlink GitHub repository**. Do not unlink. Sync is not offered, and GitHub is unchanged. Add the repository back, and Sync works again.
- **R5** (optional, eight hours or more after the last link). Open the settings page. Expected: the account shows as not linked because the user token expired. Linking again restores Sync.

### Export and leaks

- **E0** (shot). Create a blank project, open the GitHub dialog and try **Create a GitHub repository**. Expected: "Please check that you have permission to create the repository." No repository appears on GitHub. Record whether the form also showed "Something went wrong" (organization list).
- **Z1**. Download the imported project as ZIP. On the laptop, run `unzip -p project.zip | grep -c -E 'ghu_|ghr_'`. Expected: 0.
- **S1**. The services write their logs to `/var/log/overleaf/*.log` inside the container; `docker compose logs` does not show them. On the host, run `docker compose exec -T web sh -c 'cat /var/log/overleaf/*.log' | grep -c -E 'ghu_|ghr_'`. Expected: 0. Then run `bash -c 'docker compose exec -T web sh -c "cat /var/log/overleaf/*.log" | grep -c -F -f <(sed -n "s/^GITHUB_SYNC_CLIENT_SECRET=//p" github-app.env)'`. Expected: 0. Both commands print counts only and keep the secret out of the process list.

## Clean-up

1. Unlink in the app's settings.
2. On GitHub, open the app's settings > Advanced > **Delete GitHub App**. This removes its installation and all its tokens. Delete the test repository if you no longer need it.
3. Host: `docker compose -f compose.yml -f compose.source.yml down -v`, then `rm -rf certs out e2e stack-secrets.env github-app.env github-app.json register-app.html .register-state`.

Record the results on #50 with screenshots and the step IDs. GitHub Sync stays disabled on the Institute deployment until the maintainer decides otherwise.
