# causa-bob-web

The Causa website: product pages, a simulated RCA flow, comparisons, About (team), Contact, and a documentation site generated from this repository's Markdown.

- **Static output.** No framework or runtime. Everything lands in `dist/` and can be hosted anywhere.
- **Light and dark themes.** Follows the OS preference, with a toggle that is remembered.
- **Docs are never copied by hand.** `docs/**/*.md` and `GETTING_STARTED.md` are rendered at build time with a sidebar, per-page table of contents, syntax highlighting, copy buttons, Mermaid diagrams, previous/next links, full-text search (`/` or `Ctrl/Cmd+K`), and "Edit on GitHub" links. A new Markdown file appears automatically.
- **Relative links only.** The same build works at a domain root, under `/<repo>/`, and under `/<repo>/branch/<name>/`.

## Develop

```bash
cd causa-bob-web
npm ci
npm run dev        # build, then serve dist/ on http://localhost:4173
npm run build      # build only
```

Requires Node 20+. `PORT=8080 npm run serve` changes the port.

The build prints **link warnings** for broken links found inside the docs sources (for example a table-of-contents entry pointing to a heading that does not exist). It **fails** only for broken links in the site's own pages.

## Layout

```
src/pages/        index.html, about.html, contact.html, 404.html   (page bodies)
src/partials/     layout, header, footer
src/templates/    doc.html, docs-index.html
src/assets/       css/site.css, js/main.js (theme, nav, search), js/home.js (simulator), js/docs.js
src/data/site.json  name, repo URL, extra search entries
scripts/          build.mjs, serve.mjs, deploy-pages.sh, cleanup-pages.sh, slugify.sh
```

Where to edit common things:

| Change | File |
|---|---|
| Team section (links to GitHub contributors) | `src/pages/about.html` (`#team`) |
| Repository URL | `src/data/site.json` (`repo`) |
| Simulator scenarios | `src/assets/js/home.js` (`SCENARIOS`) |
| Docs sidebar grouping and order | `GROUPS` in `scripts/build.mjs` |
| Colours | CSS variables at the top of `src/assets/css/site.css` |

Page metadata is a JSON comment on the first line of a page, for example `<!--meta:{"title":"About","nav":"about"}-->`.

## Publishing (GitHub Pages, per branch)

`.github/workflows/causa-website.yaml` builds the site from the docs **of the branch that was pushed** and publishes it to the `gh-pages` branch:

| Branch | URL |
|---|---|
| `main` / `master` | `https://<owner>.github.io/<repo>/` |
| any other | `https://<owner>.github.io/<repo>/branch/<branch-slug>/` |

Each branch only writes its own folder, so branches never overwrite each other. Concurrent runs retry on a push race. Previews carry a banner and `noindex`. Pull requests build and upload an artifact but do not publish. `.github/workflows/causa-website-cleanup.yaml` removes a preview when its branch is deleted. GitHub runs `delete` workflows from the default branch, so that file must exist on `main`.

**One-time setup:** Settings, Pages, Source "Deploy from a branch", branch `gh-pages`, folder `/ (root)`.

To use a custom domain, set the repository variable `SITE_BASE_URL` (Settings, Variables), for example `https://causa.example.org`.

Manual deploy of an existing build:

```bash
npm run build
DIST_DIR=dist bash scripts/deploy-pages.sh "$(git branch --show-current)"
```

## Content notes

Numbers and claims on the site come from the repository: 5 alert rules (`GETTING_STARTED.md`), 6 skill packs (`src/main/resources/skills`), LLM providers (`docs/llm`), the sample diagnosis (`docs/api/diagnostics-api.md`), and the roadmap items (README and `ibmbob/`, `claude/` design notes). The simulator uses illustrative data and says so on the page. Update the site when those facts change.
