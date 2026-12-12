# Password resets lead to DCS (#141)

Date: 13 December 2026.

## What changed

IIT Mandi passwords are managed by DCS, so the sign-in page now has one way to
reset a password. With `OVERLEAF_PASSWORD_RESET_URL` set in `server.env`:

- **Forgot your password?** and the link in the wrong-password message open
  the DCS page, with no referrer.
- `/user/password/reset` redirects there (302), so links from the settings
  page and old bookmarks end up in the same place.
- The text under the form says that DCS manages the passwords.

Without the setting, everything stays as before: the app's own reset form,
which sends a reset email and so needs a mail server.

## How it was checked

- Server: the release image `4fdcbd7` on a disposable stack, with this branch's
  `server.env`, `settings.js`, `login.pug` and `PasswordResetController.mjs`
  mounted over it, so the sign-in page renders in directory mode as on the
  live site. Signed out only; no accounts needed.
- Browser: `fixtures/password-reset-141/reset-links.mjs` in the Playwright
  1.52 image, headless, at 1280 and 375 px. It answers requests to the DCS
  host with a stub rather than loading the real page, and reads the reset
  page's redirect without following it.

| Run | Result |
| --- | --- |
| With the DCS address | 8 of 8: both links and the hint point to DCS, the reset page answers 302 to it, the support text names DCS |
| Setting left out | 7 of 7: links and hint point to `/user/password/reset`, which renders the app's form |
| `http://` address, or text that is not an address | the settings file refuses to load, so the app does not start |
| `https://` address | loads |

Unit tests: `test/unit/src/PasswordReset/PasswordResetController.test.mjs`
(now run in CI) covers the redirect and the unchanged form.

## Screenshots

- [Sign-in page with the setting, desktop](evidence/password-reset-141-login-dcs-desktop.png)
- [Sign-in page with the setting, phone](evidence/password-reset-141-login-dcs-phone.png)

Without the setting the page looks the same; only the link targets differ.
