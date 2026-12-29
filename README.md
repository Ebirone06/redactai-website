# RedactAI product website

A standalone static site for the RedactAI local application. The Overview, Capabilities, and Download & Setup pages use rendered HTML, CSS, and small browser enhancements for navigation, profile search, and motion. There are no runtime dependencies or document-handling endpoints.

## Build and preview

Use Node.js 22 and Python 3 for the build, tests and local preview.

```sh
npm test
npm run build
npm run preview
```

Open [the localhost preview](http://127.0.0.1:4173/). The production files are written to `dist/`. All page and asset links are relative, so the output works at a custom domain root or a GitHub Pages repository subpath. Each route contains its own index file and supports direct navigation and refresh.

The public copy and illustrative workspace screens are in `build.mjs`. The sanitized descriptions of supported categories and profiles are in `src/content.mjs`. Shared monochromatic tokens and responsive layouts are in `src/assets/site.css`. Geist and Geist Mono are bundled with their SIL Open Font License in `src/assets/fonts/`.

## Configure distribution

The canonical website URL is in `site.config.json`. A local preview can supply a test-only HTTPS canonical URL through `SITE_URL`. The application repository, approved tag, file sizes and expected digests are maintained in `release.config.json`. Review all changes to that file against the independently approved release. The website derives links from the pin, and runs no release API queries in the browser.

## Release and content integrity

`npm run build` uses the reviewed `release.config.json` without network access. The actual rendered HTML and exact deployment file inventory are validated using Python 3's standard library. It requires Node.js 22 and Python 3. `npm test` covers local route, security policy and invalid-release cases. The production-compatible output points to the approved v0.1.1 release. Before deploying, `npm run verify:release` checks the explicit tag, repository ID, exact ZIP/checksum metadata and downloaded bytes. Failed online evidence stops deployment. The pinned checksum establishes integrity against the reviewed configuration. It does not establish publisher authentication.

The candidate Pages workflow validates PRs without deployment privileges. After separate owner approval to install the workflow, a manual run on the official repository's main branch builds, checks the live release bytes and deploys the uploaded artifact. Keep the current Pages deployment controls until the replacement workflow and rollback have been rehearsed.

See the [GitHub Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
