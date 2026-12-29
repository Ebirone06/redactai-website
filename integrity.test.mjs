import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approvedRelease, readApprovedRelease } from "./release.mjs";
import { verifyPublicRelease } from "./verify-release.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const site = "https://ebirone06.github.io/redactai-website";
const archive = Buffer.from("Synthetic archive bytes only.");
const stable = await readApprovedRelease();
const checksum = Buffer.from(`${hash(archive)}  ${stable.archive.name}\n`);
const simulated = approvedRelease({ ...stable, version: "v9.9.9",
  archive: { name: stable.archive.name, size: archive.length, sha256: hash(archive) },
  checksum: { name: stable.checksum.name, size: checksum.length, sha256: hash(checksum) } });

function fixtures() {
  const api = `https://api.github.com/repos/${simulated.slug}`;
  const publicAsset = (x) => ({ name: x.name, state: "uploaded", size: x.size,
    digest: `sha256:${x.sha256}`, browser_download_url: x.url });
  return new Map([
    [api, { full_name: simulated.slug, id: simulated.repositoryId, owner: { id: simulated.ownerId } }],
    [`${api}/git/ref/tags/${simulated.version}`, { ref: `refs/tags/${simulated.version}`, object: { type: "commit", sha: simulated.commit } }],
    [`${api}/releases/tags/${simulated.version}`, { tag_name: simulated.version, html_url: simulated.releaseURL,
      draft: false, prerelease: false, published_at: simulated.publishedDate + "T00:00:00Z",
      assets: [publicAsset(simulated.archive), publicAsset(simulated.checksum)] }],
    [simulated.archive.url, archive], [simulated.checksum.url, checksum],
  ]);
}
const requester = (data) => async (url) => {
  const value = data.get(url);
  if (value instanceof Response) return value;
  if (value === undefined) return new Response("", { status: 503 });
  return Buffer.isBuffer(value) ? new Response(value) : Response.json(value);
};

test("release pin and separated future signing gate", async () => {
  assert.throws(() => approvedRelease(), /repository/);
  assert.throws(() => approvedRelease({ ...stable, repository: "other" }), /repository/);
  assert.throws(() => approvedRelease({ ...stable, version: "latest" }), /identity/);
  assert.throws(() => approvedRelease({ ...stable, archive: { ...stable.archive, name: "other.zip" } }), /asset/);
  await assert.rejects(verifyPublicRelease({ ...simulated, authenticity: "attestation-required" }, async () => {
    assert.fail("Future release must stop before network access without approval evidence");
  }), /attestation evidence/);
});

test("public gate matches metadata, downloaded bytes and approved GitHub delivery redirect", async () => {
  const data = fixtures();
  const redirect = "https://release-assets.githubusercontent.com/synthetic?fixture=1";
  data.set(simulated.archive.url, Response.redirect(redirect));
  data.set(redirect, archive);
  const result = await verifyPublicRelease(simulated, requester(data));
  assert.equal(result.archiveSha256, hash(archive));
  assert.equal(result.publisherAuthentication, "not established");
});

for (const [label, replace, reason] of [
  ["incorrect size", (data) => data.set(simulated.archive.url, archive.subarray(1)), /size/],
  ["incorrect hash", (data) => data.set(simulated.archive.url, Buffer.alloc(archive.length)), /SHA-256/],
  ["missing checksum", (data) => data.delete(simulated.checksum.url), /unavailable/],
  ["unavailable API", (data) => data.delete(`https://api.github.com/repos/${simulated.slug}`), /unavailable/],
  ["unapproved delivery host", (data) => data.set(simulated.archive.url, Response.redirect("https://example.invalid/archive")), /delivery origin/],
  ["wrong published version", (data) => {
    const row = data.get(`https://api.github.com/repos/${simulated.slug}/releases/tags/${simulated.version}`);
    row.tag_name = "v9.9.8";
  }, /metadata/],
]) test(label, async () => {
  const data = fixtures();
  replace(data);
  await assert.rejects(verifyPublicRelease(simulated, requester(data)), reason);
});

test("generated HTML and asset validation rejects controlled drift", async (context) => {
  const parent = await mkdtemp(join(tmpdir(), "redactai-integrity-"));
  context.after(() => rm(parent, { recursive: true, force: true }));
  const valid = join(parent, "valid");
  const built = spawnSync(process.execPath, ["build.mjs"], {
    env: { ...process.env, SITE_URL: site, SITE_OUTPUT: valid }, encoding: "utf8",
  });
  assert.equal(built.status, 0, built.stderr);
  for (const [name, edit] of [
    ["wrong host", (html) => html.replace(stable.archive.url, "https://example.invalid/asset.zip")],
    ["wrong repository", (html) => html.replace(stable.archive.url, stable.archive.url.replace("redactai-app", "other"))],
    ["wrong version", (html) => html.replace(stable.archive.url, stable.archive.url.replace(stable.version, "v9.9.9"))],
    ["wrong filename", (html) => html.replace(stable.archive.url, stable.archive.url + ".bak")],
    ["credential", (html) => html.replace(stable.archive.url, stable.archive.url.replace("github.com", "name@github.com"))],
    ["query", (html) => html.replace(stable.archive.url, stable.archive.url + "?wrong=1")],
    ["fragment", (html) => html.replace(stable.archive.url, stable.archive.url + "#unexpected")],
    ["conflicting duplicate", (html) => html.replace("</main>", `<a href="${stable.archive.url}">Extra</a></main>`)],
    ["missing checksum", (html) => html.replace(stable.checksum.url, "#main")],
  ]) {
    const copy = join(parent, name);
    await cp(valid, copy, { recursive: true });
    const page = join(copy, "download/index.html");
    const original = await readFile(page, "utf8");
    // Mutate markup anchors, leaving the integrity-protected JSON-LD untouched.
    await writeFile(page, original.replace(/<body>[\s\S]*/, edit));
    const checked = spawnSync("python3", ["validate-site.py", copy, JSON.stringify(stable), site], { encoding: "utf8" });
    assert.notEqual(checked.status, 0, name);
  }
  for (const [name, file] of [["incomplete build", "capabilities/index.html"], ["missing asset", "assets/site.js"]]) {
    const copy = join(parent, name);
    await cp(valid, copy, { recursive: true });
    await rm(join(copy, file));
    assert.notEqual(spawnSync("python3", ["validate-site.py", copy, JSON.stringify(stable), site]).status, 0, name);
  }
  const source = join(parent, "source");
  await cp(".", source, { recursive: true, filter: (path) => !/(?:^|\/)(?:\.git|dist)(?:\/|$)/.test(path) });
  await rm(join(source, "release.config.json"));
  assert.notEqual(spawnSync(process.execPath, ["build.mjs"], { cwd: source }).status, 0, "missing release configuration");
});
