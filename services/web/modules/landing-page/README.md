# Landing page

The page at the site's address for people who are not logged in. Its words and figures are pictures made by LaTeX, and the page shows the source they were made from.

- `LANDING_PAGE_ENABLED=true` turns it on. Without it, `/` sends visitors to the login page as before.
- People who are logged in go on to their projects. All other addresses keep their own login rules.

| Path | What it holds |
|---|---|
| `latex/*.tex` | The source of every word and drawing, also shown on the page |
| `latex/build.sh` | Makes the pictures in `services/web/public/img/landing-page` |
| `app/views/landing-page.pug` | The page, with the same words as text for screen readers and search |
| `app/src/LandingPageFiles.mjs` | Reads the pictures and the source for the page |
| `frontend` | The styles, the mountain that turns, the source pane and the enlarged templates |
| `frontend/js/help-latex.ts` | Writes the help page (`/learn`) as LaTeX in the browser, for the same source pane. It follows the help page by itself |

## Changing the words

1. Change the text in `latex/landing.tex` or `latex/hindi.tex`, and the same text in `app/views/landing-page.pug`. Leave out the product name, limits and the way to log in: they are settings, and a picture cannot follow them.
2. Run `latex/build.sh words`. It needs TeX Live, dvisvgm and Noto Sans Devanagari.
3. Commit the pictures with the source.

`latex/build.sh` without `words` also draws Figure 1 again, once for every ten degrees. That also needs Poppler, and Python with Pillow and NumPy.

## Template pictures

`template-*.webp` are the first pages of the templates in `modules/iitmandi-templates`. After a change to a template, compile it as described there, then:

```sh
pdftocairo -png -singlefile -f 1 -l 1 -scale-to-x 778 -scale-to-y -1 main.pdf page
cwebp -q 80 page.png -o template-thesis.webp   # 1100 wide for the presentation
```
