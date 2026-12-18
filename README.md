# RedactAI product website

A standalone static site for the RedactAI local application. The Overview, Capabilities, and Download & Setup pages use rendered HTML, CSS, and small browser enhancements for navigation, profile search, and motion. There are no runtime dependencies or document-handling endpoints.

## Build and preview

Use Node.js 22 and Python 3 for the optional preview server.

```sh
npm test
npm run build
npm run preview
```

Open [the localhost preview](http://127.0.0.1:4173/). The production files are written to `dist/`. All page and asset links are relative, so the output works at a custom domain root or a GitHub Pages repository subpath. Each route contains its own index file and supports direct navigation and refresh.

The public copy and illustrative workspace screens are in `build.mjs`. The sanitized descriptions of supported categories and profiles are in `src/content.mjs`. Shared monochromatic tokens and responsive layouts are in `src/assets/site.css`. Geist and Geist Mono are bundled with their SIL Open Font License in `src/assets/fonts/`.

## Configure distribution

Set the following fields in `site.config.json` when their real URLs are available.

- `websiteUrl` for canonical URLs, sitemap, and absolute social-image URLs. The Pages workflow supplies the deployment URL.
- `repositoryUrl` for the public application repository. It can also be supplied with the `TOOL_REPOSITORY_URL` environment variable or GitHub Actions repository variable.
- Optional `documentationUrl`, `issuesUrl`, and `licenseUrl`. Add these only after confirming availability and access.

The build requests the latest stable release from the configured public repository. It accepts the Linux archive only when the release provides both the expected ZIP and its SHA-256 file. If GitHub is unavailable, the release link remains available and the package button is omitted. Without a repository URL, the site presents the setup guide. Set `FETCH_RELEASES=0` to build without the release lookup.

## Publish on GitHub Pages

After publication is authorized, create a public empty GitHub repository for this directory. Choose **Settings → Pages → Build and deployment → Source → GitHub Actions**. If the application's public repository exists, set the `TOOL_REPOSITORY_URL` Actions variable to its real URL. The workflow builds and deploys the generated static files on pushes to `main`. Run the workflow again when a new application release should appear on the site.

```sh
git init -b main
git add .github .gitignore README.md package.json site.config.json build.mjs website.test.mjs src
git commit -m "Build RedactAI product website"
git remote add origin "$WEBSITE_REPOSITORY_URL"
git push -u origin main
```

Set `WEBSITE_REPOSITORY_URL` to the repository URL created for the website. Check the workflow deployment output before announcing the URL. See the [GitHub Pages custom workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
