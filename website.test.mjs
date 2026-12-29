import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

test("three standalone pages build for GitHub Pages and have valid local routes", async () => {
  const destination = await mkdtemp(join(tmpdir(), "redactai-pages-"));
  try {
    Object.assign(process.env, {
      SITE_URL: "https://example.invalid/project", SITE_OUTPUT: destination,
    });
    await import("./build.mjs");
    const pages = ["index.html", "capabilities/index.html", "download/index.html"];
    assert.deepEqual((await readdir(destination)).sort(), [".nojekyll", "assets", "capabilities", "download", "index.html", "robots.txt", "sitemap.xml"]);
    for (const page of pages) {
      const html = await readFile(join(destination, page), "utf8");
      assert.match(html, /https:\/\/example\.invalid\/project\//);
      assert.match(html, /aria-current="page"/);
      assert.match(html, /Developed by/);
      assert.match(html, /href="https:\/\/ebironemichael\.vercel\.app\/" target="_blank" rel="noopener noreferrer">Ebirone Michael/);
      assert.match(html, /href="https:\/\/github\.com\/Ebirone06" target="_blank" rel="noopener noreferrer">GitHub/);
      assert.match(html, /aria-label="Footer navigation"[^]*?href="https:\/\/github\.com\/Ebirone06\/redactai-app">GitHub/);
      assert.doesNotMatch(html, /127\.0\.0\.1|localhost|type="file"|multipart\/form-data|<form/);
      for (const entry of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
        const url = entry[1];
        if (/^(?:https?:|#)/.test(url)) continue;
        const local = resolve(destination, dirname(page), url.split("#")[0]);
        assert((await stat(local)).isFile() || (await stat(join(local, "index.html"))).isFile(), url);
      }
    }
    const capabilities = await readFile(join(destination, pages[1]), "utf8");
    assert.equal([...capabilities.matchAll(/<details data-profile>/g)].length, 18);
    assert.equal([...capabilities.matchAll(/<li><span>[A-Z]{2,4}<\/span><h3>/g)].length, 19);
    const downloads = await readFile(join(destination, pages[2]), "utf8");
    assert.match(downloads, /Download Linux source archive/);
    assert.match(downloads, /releases\/download\/v0\.1\.1\/redactai-linux-source\.zip\.sha256/);
  } finally {
    await rm(destination, { recursive: true, force: true });
  }
});
