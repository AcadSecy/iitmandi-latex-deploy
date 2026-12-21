# One logo on the project list pages

The duplicate-logo report in #41 was a regression after #307 removed `OVERLEAF_NAV_TITLE`: the top navbar started showing the IIT Mandi LaTeX wordmark, while the project-list sidebar still rendered `DsNavOverleafLogo`, so `/project` and `/project/trashed` showed the brand twice. #318 removed the sidebar render and its unused component/rule.

## Environment

- **When:** 21 December 2026, 21:20 UTC.
- **Where:** `https://latex.iitmandi.ac.in`, through the Institute proxy.
- **Release:** `ae56b7bfa5b1754e760b753a6298c008a9bfe489` (`public/staging` after #318). `/report-problem` reports `ae56b7bfa5b1`.
- **Deploy:** Server image run [50886266174](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/50886266174) completed successfully; CI for #318 was run [50883927037](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/50883927037).
- **Browser:** headless Chromium 156, authenticated with the test account, at 1440 × 900 and 390 × 844. No visible browser window was opened.

## Before and after

Before #318, on `staging` `42bcd2a4abec`, the projects page had two brand links: the navbar wordmark at the top and a second stacked sidebar lockup below it.

![Projects page before #318](evidence/issue41-before-projects-desktop.png)

After #318, the same page has one visible brand link, the navbar `.navbar-brand .navbar-logo`. The sidebar logo node count is 0.

![Projects page after #318](evidence/issue41-after-projects-desktop.png)

The measurements from the DOM checks are in [project-list-logo-41-after.json](evidence/project-list-logo-41-after.json):

| View | Sidebar logo nodes | Visible brand links | Navbar wordmark |
| --- | ---: | ---: | --- |
| `/project`, before #318 | 1 | 2 | visible |
| `/project`, after #318, 1440 × 900 | 0 | 1 | visible |
| `/project`, after #318, 390 × 844 | 0 | 1 | visible |
| `/project/trashed`, after #318, 1440 × 900 | 0 | 1 | visible |

At 390 × 844 the sidebar is hidden by its normal responsive rule; the only brand mark is still the navbar wordmark.

![Projects page at 390px after #318](evidence/issue41-after-projects-narrow.png)

![Trash page after #318](evidence/issue41-after-trash-desktop.png)

The footer and license line remain readable, and the `Report a problem` and `License and source code` links are unchanged on both pages. The sidebar keeps its filters, storage meter, survey slot, Trash/Account links and plain `IIT MANDI LATEX` footer label.

## Release smoke check

The final release smoke check reports `ae56b7bfa5b1` and passes the public status, real-time handshake/WebSocket, test-account join/open/edit/undo, and compile/PDF-download checks. The only failure is the existing support-mailbox check, because the report link still uses the reserved test domain; that is the separate mail/SMTP blocker, not a regression from #318. The complete record is in [smoke-20261221T212013Z.json](evidence/smoke-20261221T212013Z.json) and [smoke-20261221T212013Z.md](evidence/smoke-20261221T212013Z.md).
