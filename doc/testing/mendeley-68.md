# Mendeley: what works today, and whether to connect it (#68)

Written on 25 December 2026 from the source of the live build (`da59481a0e`), the comments on #68 and Mendeley's public pages, read the same day. No Mendeley account was used and no application was registered.

## Decision

**No live connection to Mendeley. Go on with a `.bib` file.** People export their references from Mendeley as BibTeX, upload the file, and cite from it. This works now. It needs no agreement with Mendeley and no access to anybody's library. When to look at this again is at the end.

## What works today, without a connection

| Step | What happens | Shown by |
| --- | --- | --- |
| Export from Mendeley | Mendeley Reference Manager and the older Mendeley Desktop both export BibTeX (`.bib`), RIS and EndNote XML. PDFs are not in the export. | [Mendeley's support page](https://www.elsevier.support/mendeley/answer/how-can-i-export-my-library), last changed in April 2022. **Not tried by us.** |
| Upload the `.bib` file | It is a normal project file. The upload does not change it. | Comments on #68, 23 and 24 November |
| Find and cite | Ctrl+Space inside `\cite{}` opens the reference search: author, title, year, journal, publisher, keywords and key. Accents may be left out. A DOI is not searched. | #58, #341, `advanced-reference-index.ts` |
| Upload a newer export over it | The search shows the new references and drops the old ones without a reload, in two sessions at once. | #87; repeated on 23 December |
| Edit references in a form | **Visual** on a `.bib` file shows a list and a form for each reference. The repository has it switched off; on the live site it is on (read from the public help page). | #468. **Not tried with a file from Mendeley.** |
| Large libraries | 5,000 references load in 0.2 s and a search takes 17 ms in the test environment. The search reads up to 6 MB of `.bib` text in a project, and says so when some is left out. | #341 |

What the tests found in the finished PDF and in the search:

| Case | Result |
| --- | --- |
| Accented names, `&`, `%`, `_`, `$`, `#`, capitals kept by braces, a DOI or address with `_` or `%` | Correct in the PDF with BibTeX and with Biber |
| Four public files from Mendeley Desktop, 790 references | Keys, authors, accents and titles are read correctly by the search. Three defects were found and fixed (#341). |
| Extra Mendeley fields (`file`, `mendeley-groups`, `abstract`) | No error. They stay in the file and are not printed. |
| The same key twice in one file | LaTeX uses the first reference. The search now warns (#341). The command **Tidy .bib file** removes exact copies and names the keys that differ. |
| The same key in two files | The search names both files. Biber gives no message. |
| Month written as `{jan}` | Biber warns that sorting by date may be wrong. What Mendeley writes is not checked. |
| Hindi and other scripts | Empty in the PDF until the project uses a suitable font (#67) |
| RIS or EndNote XML | Stored as a file, but nothing reads it. Export BibTeX instead. |

Somebody who can only view a project gets no upload buttons (SL-09 in [share-links-17.md](share-links-17.md)), and the server asks for write access (`UploadsRouter.mjs`).

**Not checked:** a file exported from the present Mendeley Reference Manager, and going back in **History** after a new export replaced the old file.

## What is in the source

- **Mendeley:** only leftovers from upstream. There are settings on the account, 17 texts, a logo, and a request format that accepts `mendeley`. Nothing answers that request, so there is no button and no sync.
- **Zotero:** a whole module, about 900 lines on the server and 1,200 in the browser, without tests of its own. It is off in the repository's settings: `ENABLED_LINKED_FILE_TYPES` does not list it. We have not seen it work. It is the pattern a Mendeley module would follow.

## What a connection would need

From Mendeley's developer pages on [registration](https://dev.mendeley.com/reference/topics/application_registration.html), [authorization](https://dev.mendeley.com/reference/topics/authorization_auth_code.html), the [API](https://dev.mendeley.com/methods/) and [paging](https://dev.mendeley.com/reference/topics/pagination.html):

| Topic | What the pages say | What it means here |
| --- | --- | --- |
| Registration | Free, by somebody signed in to a Mendeley account. Gives an ID and a secret. | The Institute would have to own that account, not one student. |
| Access | OAuth 2.0 with a sign-in page at Mendeley. The only scope is `all`. | A connection could also change and delete references. A read-only one is not offered. |
| Tokens | An access token lasts one hour. The refresh token "is valid indefinitely". | The server would hold a lasting key to each person's library. It would have to be stored encrypted, and deleted on **Unlink** and with the account. |
| References | The whole library as BibTeX, 20 references to a page, 500 at most, with citation keys. The page does not say that BibTeX can be limited to one group. | Enough for a "refresh this file" button like the one for Zotero. |
| Limits | Too many requests get error 429, and the page gives an address to write to. | No number is published there, so load for a whole campus cannot be planned. |

Could not be checked:

- separate terms for the API: the address we tried was refused. The [general terms](https://www.elsevier.com/legal/elsevier-mendeley-terms-and-conditions) can change at any time;
- how a person or our server withdraws a token at Mendeley;
- how well the API is looked after. The front page of the developer site still announces changes for early 2021.

The work, if it is ever wanted: a module like the Zotero one (sign-in, token store, fetching page by page, one linked `.bib` file, refresh, unlink), tests that the Zotero module does not have, a page for the help, and somebody who renews the secret and answers when Mendeley changes something. There is no fee that we found and no Mendeley code to license.

## Why not now

- The file route does the job. The only gain would be one click in place of an export and an upload.
- The connection would ask for far more access than it needs.
- Nobody has asked for it on #68, and no registration for the Institute is on record.

## When to look again

All of these together: several people ask for it; the Institute owns the registration; somebody has read the terms and limits of the API; and there is a test account with made-up references. Then switch on and test the Zotero module first, because it already exists.

## Left

One real export from Mendeley Reference Manager, with its version noted: upload it, search, cite, compile, open it in **Visual**, replace it, and go back in **History**.
