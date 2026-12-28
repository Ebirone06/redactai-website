import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { capabilities, categories, profiles } from "./src/content.mjs";

const config = JSON.parse(await readFile(new URL("./site.config.json", import.meta.url)));
const output = resolve(process.env.SITE_OUTPUT || "dist");
const githubRepository = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/?$/i;
const secureUrl = (value) => {
  if (!value) return "";
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw Error("Site URLs must use HTTPS.");
  return url.href.replace(/\/$/, "");
};
const repository = secureUrl(process.env.TOOL_REPOSITORY_URL || config.repositoryUrl);
if (repository && !githubRepository.test(repository)) throw Error("Use the root URL of the application repository on github.com.");
const siteUrl = secureUrl(process.env.SITE_URL || config.websiteUrl);
const documentation = secureUrl(config.documentationUrl);
const issues = secureUrl(config.issuesUrl);
const license = secureUrl(config.licenseUrl);
const releases = repository && repository + "/releases";
const escape = (value = "") => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
})[character]);

async function latestRelease() {
  if (!repository || process.env.FETCH_RELEASES === "0") return null;
  try {
    const slug = repository.match(githubRepository)[1];
    const response = await fetch(`https://api.github.com/repos/${slug}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error(`GitHub returned ${response.status}`);
    const data = await response.json();
    if (data.draft || data.prerelease || !data.tag_name || !data.published_at) return null;
    const safeAsset = (name) => (data.assets || []).find((asset) =>
      asset.name === name && asset.state === "uploaded" &&
      asset.browser_download_url?.startsWith(releases + "/download/"));
    return {
      version: data.tag_name,
      date: new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(data.published_at)),
      notes: data.html_url?.startsWith(releases + "/tag/") ? data.html_url : releases,
      archive: safeAsset("redactai-linux-source.zip"),
      checksum: safeAsset("redactai-linux-source.zip.sha256"),
    };
  } catch (error) {
    console.warn("Release metadata unavailable. The site will offer the Releases page.", error.message);
    return null;
  }
}

const release = await latestRelease();
const asset = release?.archive && release?.checksum ? release.archive : null;
const iconPaths = {
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  diagonal: '<path d="M6 18 18 6M8 6h10v10"/>',
  down: '<path d="M12 4v15m-6-6 6 6 6-6"/>',
  scan: '<path d="M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5m3-3h10"/>',
  shield: '<path d="M12 22s7-3.4 7-10V5l-7-3-7 3v7c0 6.6 7 10 7 10Zm-3-10 2 2 4-4"/>',
  crop: '<path d="M6 3v15h15M3 6h15v15M6 18 18 6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  device: '<path d="M3 5h18v12H3zm6 16h6m-3-4v4"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 15v5h14v-5"/>',
  terminal: '<path d="M4 6l6 6-6 6m8 0h8"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  github: '<path d="M9 19c-4 1-4-2-6-2m12 4v-3a3 3 0 0 0-.8-2.3c2.7-.3 5.5-1.3 5.5-6A4.6 4.6 0 0 0 18.5 6a4.3 4.3 0 0 0-.1-3s-1-.3-3.4 1.3a12 12 0 0 0-6 0C6.6 2.7 5.6 3 5.6 3a4.3 4.3 0 0 0-.1 3A4.6 4.6 0 0 0 4 9.7c0 4.7 2.8 5.7 5.5 6A3 3 0 0 0 9 18v3"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
const mark = '<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>';
const info = (text) => `<p class="eyebrow">${text}</p>`;
const sectionLabel = (number, text) => info(`<span class="section-number">${number}</span><span class="label-divider">/</span>${text}`);
const link = (name, href, style = "", arrow = "") => href ? `<a class="${style}" href="${escape(href)}">${name}${arrow ? icon(arrow) : ""}</a>` : "";
const rootFor = (page) => page === "overview" ? "./" : "../";
const tool = (root, label = "Get the Tool", style = "button primary") => link(label, asset?.browser_download_url || releases || root + "download/", style, "diagonal");

const pages = {
  overview: {path: "", nav: "Overview", title: "Local-first PDF redaction", description: "Find, review and permanently redact sensitive information on your computer with RedactAI."},
  capabilities: {path: "capabilities/", nav: "Capabilities", title: "Capabilities", description: "Explore local PDF redaction, industry profiles, customizable detection, verification and audit reports."},
  download: {path: "download/", nav: "Download", title: "Download & Setup", description: "Find verified RedactAI releases, installation guidance and system requirements for the local workspace."},
};

function shell(page, content) {
  const spec = pages[page];
  const root = rootFor(page);
  const canonical = siteUrl ? siteUrl + "/" + spec.path : "";
  const title = `${spec.title} · ${config.productName}`;
  const navigation = Object.entries(pages).map(([key, entry]) => `<a href="${root + entry.path}"${key === page ? ' aria-current="page"' : ""}>${entry.nav}</a>`).join("");
  const structured = { "@context": "https://schema.org", "@type": "SoftwareApplication", name: config.productName, applicationCategory: "UtilitiesApplication", description: spec.description };
  if (canonical) structured.url = canonical;
  if (asset) structured.downloadUrl = asset.browser_download_url;
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#111213"><title>${escape(title)}</title>
<meta name="description" content="${escape(spec.description)}">
<meta property="og:type" content="website"><meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(spec.description)}">
<meta property="og:image" content="${escape(canonical ? siteUrl + "/assets/social.png" : root + "assets/social.png")}">
<meta property="og:image:alt" content="RedactAI local document redaction">
<meta name="twitter:card" content="summary_large_image">
${canonical ? `<link rel="canonical" href="${escape(canonical)}"><meta property="og:url" content="${escape(canonical)}">` : ""}
<link rel="icon" href="${root}assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${root}assets/site.css">
<script type="application/ld+json">${JSON.stringify(structured).replace(/</g, "\\u003c")}</script>
<script src="${root}assets/site.js" defer></script>
</head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="container header-inner">
<a class="brand" href="${root}">${mark}${escape(config.productName)}</a>
<button class="menu-toggle" type="button" hidden aria-controls="site-nav" aria-expanded="false" aria-label="Toggle navigation">${icon("menu")}</button>
<nav id="site-nav" aria-label="Main navigation">${navigation}${tool(root, "Get the Tool", "button outline nav-cta")}</nav>
</div></header>
<main id="main">${content}</main>
<footer class="container footer">
<div class="footer-main"><div><a class="brand" href="${root}">${mark}${escape(config.productName)}</a><p>Local-first PDF redaction.</p></div>
<nav aria-label="Footer navigation">${navigation}${link("GitHub", repository)}${link("Documentation", documentation || root + "download/#setup")}${link("License", license)}</nav></div>
<div class="footer-end"><span>© ${new Date().getUTCFullYear()} ${escape(config.productName)}</span><span>Document privacy, on your device.</span></div>
<div class="footer-credit"><span>Developed by</span> <a href="https://ebironemichael.vercel.app/" target="_blank" rel="noopener noreferrer">Ebirone Michael ${icon("diagonal")}</a><span aria-hidden="true">·</span><a href="https://github.com/Ebirone06" target="_blank" rel="noopener noreferrer">GitHub ${icon("diagonal")}</a></div></footer>
</body></html>`;
}

const stage = (label, active) => `<span class="mock-step${active ? " current" : ""}">${label}</span>`;
function illustration(mode = "review") {
  const review = mode === "review";
  const scan = mode === "scan";
  const title = review ? "Review & redact" : scan ? "Document workspace" : "Export";
  return `<div class="mock" aria-hidden="true">
  <div class="mock-bar"><div class="mock-name">${mark} RedactAI</div><span class="mock-local"><i></i> Local workspace</span></div>
  <div class="mock-stages">${stage("Workspace", scan)}${stage("Review", review)}${stage("Export", !review && !scan)}</div>
  <div class="mock-body"><div class="mock-title">${title}<span>Sample document</span></div>
  <div class="mock-content">${scan ? `<div class="mock-upload">${icon("file")}<strong>Choose a PDF</strong><span>sample-record.pdf</span></div>` :
    `<div class="mock-sheet"><div class="sample-doc"><i class="sample-rule"></i><span>DOCUMENT SAMPLE</span><strong>Service record</strong><i></i><i></i><span class="sample-label">CONTACT</span><b></b><i></i><b class="short"></b><i></i><i></i></div></div>`}
  <div class="mock-hits"><strong>${review ? "Detected information" : scan ? "Sensitive data" : "Verification"}</strong>
  ${(review ? [["Personal name", "PII"], ["Email address", "PII"], ["Account number", "Financial"]] :
    scan ? [["Personal information", "PII"], ["Financial information", "FIN"], ["Document metadata", "META"]] :
    [["Page regions checked", "Passed"], ["PDF structure checked", "Passed"], ["Audit available", "JSON"]]).map(([label, value]) => `<div class="mock-hit"><i>${icon(review ? "scan" : "check")}</i><div>${label}<small>${value}</small></div></div>`).join("")}
  <span class="mock-action">${review ? "Review decisions" : scan ? "Scan document" : "Download PDF"} ${icon("arrow")}</span></div></div>
  </div></div>`;
}

function featureRows(rows) {
  return `<ol class="feature-list">${rows.map(([symbol, name, description], index) => `
  <li data-reveal style="--delay:${index % 3 * 70}ms"><span class="row-index">${String(index + 1).padStart(2, "0")}</span>
  <span class="icon-tile">${icon(symbol)}</span><div><h3>${name}</h3><p>${description}</p></div></li>`).join("")}</ol>`;
}

function closing(root, heading, body) {
  return `<section class="container section closing" data-reveal><div><h2>${heading}</h2><p>${body}</p></div>
  <div class="actions">${tool(root)}${link("View on GitHub", repository, "button outline", "github")}</div></section>`;
}

const overview = `
<section class="container landing">
  <div class="hero-grid">
    <div class="hero-copy" data-reveal>
      ${info("DOCUMENT PRIVACY <span>/</span> LOCAL-FIRST")}
      <h1>Your documents.<br><span>Your device.<br>Your control.</span></h1>
      <p>Find sensitive information, review each decision and permanently redact PDFs in an open-source workspace that runs on your computer.</p>
      <div class="actions">${tool("./")}${link("Explore capabilities", "./capabilities/", "text-link", "arrow")}</div>
    </div>
    <figure class="hero-figure" data-reveal>
      ${illustration()}<figcaption>Review workspace <span>Illustrative preview · fictional data</span></figcaption>
    </figure>
  </div>
  <div class="hero-foot"><a class="eyebrow scroll-link" href="#privacy">${icon("down")} Explore the product</a><span class="eyebrow">PDF REDACTION / LOCAL APPLICATION</span></div>
</section>
<section id="privacy" class="container section" data-reveal>
  ${sectionLabel("01", "DOCUMENT PRIVACY")}
  <h2>Built for sensitive information.<br><span>Designed for careful review.</span></h2>
  <div class="editorial"><p class="section-intro">RedactAI gives you a dedicated place to identify sensitive content, choose what to remove and check the result before it leaves your hands.</p>
  ${featureRows([capabilities[0], capabilities[1], capabilities[3], ["device", "Local document processing", "Open the installed workspace in your browser and process files on your computer."]])}</div>
</section>
<section class="container section" data-reveal>
  ${sectionLabel("02", "THE WORKSPACE")}
  <h2>From scan to verified export.</h2>
  <p class="section-intro">Set the scope, inspect the page and review the export checks. These illustrations use fictional data.</p>
  <div class="preview-grid">
    <figure data-reveal>${illustration("scan")}<figcaption>Document workspace</figcaption></figure>
    <figure data-reveal>${illustration()}<figcaption>Review & redact</figcaption></figure>
    <figure data-reveal>${illustration("export")}<figcaption>Verified export</figcaption></figure>
  </div>
</section>
<section class="container section" data-reveal>
  ${sectionLabel("03", "THE PROCESS")}<h2>Four steps, on your computer.</h2>
  <ol class="process">${[["Download","Get a verified package or the source from the project release."],["Install","Set up Python and launch the workspace."],["Review & redact","Choose detection profiles, inspect the results and approve redactions."],["Export","Save the verified PDF and its optional audit report."]].map(([title, body], index) => `<li data-reveal style="--delay:${index * 70}ms"><span>${String(index + 1).padStart(2, "0")}</span><h3>${title}</h3><p>${body}</p></li>`).join("")}</ol>
</section>
<section class="container section privacy" data-reveal>
  <div>${sectionLabel("04", "PRIVACY BY DESIGN")}<h2>Keep document processing local.</h2></div>
  <p>The product site explains and distributes RedactAI. The installed app handles your PDFs through a loopback connection on your computer. Installation can download dependencies and optional language models.</p>
</section>
${closing("./", "Ready to prepare a document?", "Set up the local workspace and review your first PDF.")}`;

const capabilitiesPage = `
<section class="container subhero" data-reveal>${info("PRODUCT CAPABILITIES")}
<h1>Precision at every step.<br><span>Control over every document.</span></h1>
<p>Configure detection, inspect the results and verify the exported PDF before sharing it.</p></section>
<section class="container section" data-reveal>${sectionLabel("01", "CORE CAPABILITIES")}<h2>Tools for the whole review.</h2><div class="editorial"><p class="section-intro">Use the profiles that fit your document, then review every proposed removal in the local workspace.</p>${featureRows(capabilities)}</div></section>
<section class="container section" data-reveal>${sectionLabel("02", "INDUSTRY PROFILES")}<h2>Choose the right detection profile.</h2>
<div class="search-bar" hidden><label for="profile-search">Search industry profiles</label><input type="search" id="profile-search" placeholder="Search by industry or data type"><span id="profile-count" role="status"></span></div>
<div class="profile-list">${profiles.map(([name, body], index) => `<details data-profile><summary><span class="row-index">${String(index + 1).padStart(2, "0")}</span><span>${name}</span></summary><p>${body}</p></details>`).join("")}</div>
<p id="profile-empty" hidden>No profiles match your search.</p>
</section>
<section class="container section" data-reveal>${sectionLabel("03", "SENSITIVE DATA CATEGORIES")}<h2>Configure what the app looks for.</h2>
<ul class="category-grid">${categories.map(([key, label, body]) => `<li><span>${key}</span><h3>${label}</h3><p>${body}</p></li>`).join("")}</ul>
</section>
<section class="container section privacy" data-reveal><div>${sectionLabel("04", "LOCAL-FIRST ARCHITECTURE")}<h2>One workspace, on your device.</h2></div><div><p>PDF processing runs in the installed app. English OCR requires local Tesseract language data.</p><p>Review the scan warnings for structures that need separate inspection. QR and barcode decoding, biometric-image recognition and whole-document semantic classification remain outside automated coverage.</p></div></section>
${closing("../", "Put the workspace to use.", "Choose your installation method and open RedactAI locally.")}`;

function command(value) {
  return `<div class="command"><pre><code>${escape(value)}</code></pre><button type="button" class="copy" hidden aria-label="Copy command">Copy</button></div>`;
}

const downloadPage = `
<section class="container subhero" data-reveal>${info("DOWNLOAD / LOCAL WORKSPACE")}
<h1>Ready to work.<br><span>On your own device.</span></h1>
<p>Install RedactAI locally and open the workspace in your browser.</p><div class="actions">
${asset ? link("Download Linux source archive", asset.browser_download_url, "button primary", "download") : link("Installation instructions", "#setup", "button primary", "down")}
${link("View all releases", releases, "button outline", "diagonal")}</div></section>
<section class="container section" data-reveal>${sectionLabel("01", "RELEASE INFORMATION")}<h2>Application packages.</h2>
${release ? `<p class="section-intro">Latest stable release <strong>${escape(release.version)}</strong> · ${escape(release.date)}. ${link("Release notes", release.notes, "text-link", "diagonal")}</p>` : `<p class="section-intro">${repository ? "Release metadata is currently unavailable. Check GitHub Releases for published packages." : "GitHub distribution has not been configured. The setup guide below applies to the RedactAI source archive."}</p>`}
${asset && release.version === "v0.1.1" ? `<p id="security-update" class="section-intro"><strong>Security update available.</strong> RedactAI v0.1.1 resolves an export consistency issue in v0.1.0. Upgrade and regenerate documents after changing redaction selections.</p>` : ""}
<div class="platform-list">
<div><span class="icon-tile">${icon("terminal")}</span><div><h3>Linux</h3><p>Source archive with Python launcher · validated on x86-64</p></div><div>${asset ? link("Download", asset.browser_download_url, "button primary", "download") + link("SHA-256", release.checksum.browser_download_url, "text-link") : '<span class="status-tag">Source setup</span>'}</div></div>
<div><span class="icon-tile">${icon("device")}</span><div><h3>Windows</h3><p>Platform package pending validation.</p></div><span class="status-tag">Unavailable</span></div>
<div><span class="icon-tile">${icon("device")}</span><div><h3>macOS</h3><p>Platform package pending validation.</p></div><span class="status-tag">Unavailable</span></div>
</div></section>
<section id="setup" class="container section" data-reveal>${sectionLabel("02", "INSTALLATION GUIDE")}<h2>Set up the local workspace.</h2>
<div class="setup-grid">
<div><h3>1. Verify and extract the archive</h3><p>Save the ZIP and its checksum in the same directory. Verify the ZIP before extracting it, then open a terminal in the extracted RedactAI folder.</p>${command("sha256sum -c redactai-linux-source.zip.sha256")}</div>
<div><h3>2. Install the runtime</h3><p>The setup script creates a project-local environment and downloads the project dependencies and English name-detection model.</p>${command("python3.12 installation/setup.py --with-model")}</div>
<div><h3>3. Launch RedactAI</h3><p>The launcher prints a loopback URL and opens the local workspace in your browser. Press <kbd>Ctrl</kbd>+<kbd>C</kbd> in the launcher terminal to stop it.</p>${command(".venv/bin/python launch.py")}</div>
<div><h3>4. Update or uninstall</h3><p>To upgrade, stop the launcher, verify the new source archive and install it in a fresh folder. Reopen your document and verify the updated review before downloading a new PDF. To uninstall, stop the launcher and remove the extracted app folder after saving any exports you want to keep.</p></div>
</div></section>
<section class="container section" data-reveal>${sectionLabel("03", "SYSTEM REQUIREMENTS")}<h2>What you’ll need.</h2>
<dl class="requirements"><div><dt>Operating system</dt><dd>Linux x86-64 validated. Windows and macOS packages are pending validation.</dd></div><div><dt>Runtime</dt><dd>Python 3.12 verified, pip, a desktop browser and a local terminal.</dd></div><div><dt>OCR and verification</dt><dd>Optional Tesseract English language data for image-text detection.</dd></div><div><dt>Memory and storage</dt><dd>Minimum hardware requirements have not been benchmarked. The app accepts files up to 32 MiB and 500 pages.</dd></div><div><dt>Internet</dt><dd>Required during dependency and optional model setup. The installed app processes PDFs locally.</dd></div></dl>
</section>
<section class="container section" data-reveal>${sectionLabel("04", "DEVELOPERS")}<h2>Run from source.</h2>
<div class="setup-grid"><div><h3>Get the project</h3><p>${repository ? "RedactAI is licensed under GNU AGPL v3.0 only. Clone the public repository and enter its directory before running setup." : "Use the extracted source package or a checkout of the application project."}</p>
${repository ? command("git clone " + repository + ".git") : ""}${command("python3.12 installation/setup.py --with-model")}</div>
<div><h3>Start the application</h3><p>The launcher serves the existing frontend and API from one process. Use the terminal URL to open the workspace.</p>${command(".venv/bin/python launch.py --no-browser")}</div></div>
<div class="actions">${link("View source", repository, "button outline", "github")}${link("README", documentation, "button outline", "diagonal")}${link("Report an issue", issues, "button outline", "diagonal")}${link("Contribute", repository && repository + "/blob/main/CONTRIBUTING.md", "button outline", "diagonal")}${link("License", license, "button outline", "diagonal")}</div>
</section>`;

await mkdir(output, { recursive: true });
await cp(new URL("./src/assets", import.meta.url), resolve(output, "assets"), { recursive: true });
for (const [key, content] of Object.entries({ overview, capabilities: capabilitiesPage, download: downloadPage })) {
  const destination = resolve(output, pages[key].path, "index.html");
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, shell(key, content));
}
await writeFile(resolve(output, ".nojekyll"), "");
await writeFile(resolve(output, "robots.txt"), "User-agent: *\nAllow: /\n" + (siteUrl ? `Sitemap: ${siteUrl}/sitemap.xml\n` : ""));
if (siteUrl) {
  const sitemap = Object.values(pages).map(({ path }) => `<url><loc>${escape(siteUrl + "/" + path)}</loc></url>`).join("");
  await writeFile(resolve(output, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemap}</urlset>`);
} else {
  const { rm } = await import("node:fs/promises");
  await rm(resolve(output, "sitemap.xml"), { force: true });
}
console.log("Built three static RedactAI pages in " + output);
