# Screenshot publication manifest

All 14 original sanitized screenshots were inspected individually at full resolution. Publication copies are byte-identical; no additional masking was required. Full sender/recipient/Reply-To association is recorded in `screenshots-manifest.json`. Tokens and confirmation codes are redacted; only synthetic `.test` accounts, local origins, disposable account/project IDs and test timestamps are visible.

A screenshot cannot expose a hidden hyperlink target. Matching received-message audits verify those href values and HTML/plain-text consistency. The Mailpit HTML Check percentages shown in the UI are its own diagnostics, not the verifier pass rate.

| File                                                                       | Workflow               | Reply-To                      | Token/code handling      |
| -------------------------------------------------------------------------- | ---------------------- | ----------------------------- | ------------------------ |
| [01-testEmail.png](screenshots/01-testEmail.png)                           | testEmail              | `support@iitmandi-latex.test` | No action secret visible |
| [02-passwordResetRequested.png](screenshots/02-passwordResetRequested.png) | passwordResetRequested | `support@iitmandi-latex.test` | REDACTED                 |
| [03-registered.png](screenshots/03-registered.png)                         | registered             | `support@iitmandi-latex.test` | REDACTED                 |
| [04-projectInvite.png](screenshots/04-projectInvite.png)                   | projectInvite          | `owner@iitmandi-latex.test`   | REDACTED                 |
| [05-accessRequest.png](screenshots/05-accessRequest.png)                   | accessRequest          | `support@iitmandi-latex.test` | No action secret visible |
| [06-accessRequestDeclined.png](screenshots/06-accessRequestDeclined.png)   | accessRequestDeclined  | `support@iitmandi-latex.test` | No action secret visible |
| [07-accessRequest.png](screenshots/07-accessRequest.png)                   | accessRequest          | `support@iitmandi-latex.test` | No action secret visible |
| [08-accessRequestGranted.png](screenshots/08-accessRequestGranted.png)     | accessRequestGranted   | `support@iitmandi-latex.test` | No action secret visible |
| [09-ownershipNew.png](screenshots/09-ownershipNew.png)                     | ownershipNew           | `support@iitmandi-latex.test` | No action secret visible |
| [10-ownershipPrevious.png](screenshots/10-ownershipPrevious.png)           | ownershipPrevious      | `support@iitmandi-latex.test` | No action secret visible |
| [11-confirmCode.png](screenshots/11-confirmCode.png)                       | confirmCode            | `support@iitmandi-latex.test` | REDACTED-CODE            |
| [12-passwordChanged.png](screenshots/12-passwordChanged.png)               | passwordChanged        | `support@iitmandi-latex.test` | No action secret visible |
| [13-sessionsCleared.png](screenshots/13-sessionsCleared.png)               | sessionsCleared        | `support@iitmandi-latex.test` | No action secret visible |
| [14-testEmail.png](screenshots/14-testEmail.png)                           | testEmail (unset)      | `(absent)`                    | No action secret visible |
