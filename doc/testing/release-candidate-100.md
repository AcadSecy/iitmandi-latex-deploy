# Release candidate image and checks (#100)

The commit, checks and image of the release candidate, for the launch
decision in [launch-decision-94.md](launch-decision-94.md).

**This copy:** 12 December 2026, 04:45 UTC. It was written from GitHub and
the ghcr.io registry only. Nothing was run on the Institute server. The host
side is the last section.

## Candidate

| | |
| --- | --- |
| Commit | `f9143f0199afef0578cf041c87a270f544a24e7b`, the head of `staging`. It is the merge of #72, at 06:17 UTC on 11 December. |
| On the release hostname | The Report a problem page showed the version `f9143f0199af` between 12:57 and 13:02 UTC on 11 December (#98, #116, #141). |
| New since the 10 December draft (`ef1869d`) | #229 (the 18 merged-back pull requests, the #13 storage fix and the #231 method override), #232, #233, #88 (campus LDAP, off: see below), #230, #234, #235, #228, #203 and #72. |

Campus LDAP from #88 is in the image but is off. It turns on only if
`compose/campus-ldap.env` is installed on the host, and no deployment
installs that file. It stays off (#97).

## Checks

| Check | Run | Result |
| --- | --- | --- |
| Server image, Build and check, on the push to `staging` | [48727166876](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48727166876) (job 149793259006, 06:31 to 06:40 UTC) | success |
| #72 head `acb322c`, Server image | [48613237306](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48613237306) | success |
| #203 head `3c71e33`, Server image | [48608378147](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48608378147) | success |
| #228 head `b2fe3bd`, Server image and CI | [48565653341](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48565653341), [48565717148](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48565717148) | success |
| CI (`ci.yml`) on `staging` | [48724898929](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48724898929), on `aa8c2a5` | success |

CI did not run on `f9143f0` itself. Between `aa8c2a5` and `f9143f0`, only
#228 changed code:

- the default app name in `server-ce/Dockerfile` and `docker-compose.yml`;
- `replyToAddress` in `server-ce/config/settings.js`;
- two email unit tests.

CI passed on #228's head. Every other change is documentation and evidence.

## Image

Read from ghcr.io on 12 December at 04:40 UTC. Each digest below was checked
by hashing the bytes the registry sent. The values therefore do not depend on
the network path they came through.

| | |
| --- | --- |
| Tags | `ghcr.io/acadsecy/iitmandi-latex-server:f9143f0199afef0578cf041c87a270f544a24e7b` and `:staging` |
| Repository digest (OCI index) | `sha256:2cc8b6ce0fefaecbdaedc14ce3b6912e49b70b3a67b04c55287488444f5f8354`. Both tags point to it. It is the same as the manifest list the build exported (line 633 of the job log). |
| amd64 image manifest | `sha256:4cf48ccd65d400c485619cf503188247a008c047051ba5424b28eeea567bba8c` |
| Image config | `sha256:5c7f440ff4c27f9bb680d2916c8cfc47598e7b3899484cd5bcec5dfc634a2cf0` |
| `com.overleaf.ce.revision` | `f9143f0199afef0578cf041c87a270f544a24e7b` |
| `org.iitmandi.compile-image` | `ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:187c816413c010ad332d7b6f9b193342a4c7fcc96baf6083c9410e81dd69dbd0`. This is unchanged since the 2 December baseline and `ef1869d`. |

The smoke check (#149) takes the repository digest:
`--expect-commit f9143f0199afef0578cf041c87a270f544a24e7b --expect-digest sha256:2cc8b6ce0fefaecbdaedc14ce3b6912e49b70b3a67b04c55287488444f5f8354`.

## Still to do on the host

As the deploy user:

```
cat /srv/iitmandi-latex/deploy/deployed-commit
grep ^LATEX_IMAGE= /srv/iitmandi-latex/compose/.env
docker inspect -f '{{.Image}}' iitmandi-latex
docker image inspect --format '{{.Id}} {{index .RepoDigests 0}} {{index .Config.Labels "com.overleaf.ce.revision"}} {{index .Config.Labels "org.iitmandi.compile-image"}}' \
  ghcr.io/acadsecy/iitmandi-latex-server:f9143f0199afef0578cf041c87a270f544a24e7b
docker image inspect --format '{{.Id}} {{.RepoDigests}}' iitmandi/texlive-pi:2026.1
```

The candidate is confirmed when:

- `deployed-commit` and `LATEX_IMAGE` name `f9143f0199af…`.
- The repository digest is `…@sha256:2cc8b6ce…`.
- The running container's image equals the image's `Id`. The `Id` is
  `sha256:2cc8b6ce…` with the containerd image store, or `sha256:5c7f440f…`
  with the classic store.
- The compile alias shows `sha256:187c8164…`.

If `staging` moves before the decision, repeat this record for the new head.
