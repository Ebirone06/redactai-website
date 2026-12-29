import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { readApprovedRelease } from "./release.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fail = (message) => { throw new Error(message); };
const options = () => ({ redirect: "manual", signal: AbortSignal.timeout(20000) });
const deliveryHosts = new Set(["release-assets.githubusercontent.com", "objects.githubusercontent.com"]);

async function boundedBytes(response, limit, label) {
  if (!response.ok || !response.body) fail(`${label} unavailable (HTTP ${response.status}).`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) fail(`${label}: unexpected size.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function download(asset, fetcher) {
  let response = await fetcher(asset.url, options());
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get("location");
    if (!location) fail("Missing GitHub asset delivery location.");
    const url = new URL(location);
    if (url.protocol !== "https:" || !deliveryHosts.has(url.hostname) || url.port ||
        url.username || url.password || url.hash) fail("Unapproved GitHub delivery origin.");
    await response.body?.cancel();
    response = await fetcher(url.href, options());
  }
  const bytes = await boundedBytes(response, asset.size, asset.name);
  if (bytes.length !== asset.size) fail(`${asset.name}: unexpected size.`);
  if (digest(bytes) !== asset.sha256) fail(`${asset.name}: SHA-256 mismatch.`);
  return bytes;
}

export async function verifyPublicRelease(pin, fetcher = fetch) {
  if (pin.authenticity !== "checksum-only") fail("Required attestation evidence is unavailable.");
  const api = `https://api.github.com/repos/${pin.slug}`;
  const json = async (suffix) => {
    const response = await fetcher(api + suffix, {
      ...options(), headers: { Accept: "application/vnd.github+json" },
    });
    return JSON.parse(await boundedBytes(response, 2_000_000, "GitHub release metadata"));
  };
  const [repository, tag, release] = await Promise.all([
    json(""), json(`/git/ref/tags/${pin.version}`), json(`/releases/tags/${pin.version}`),
  ]);
  if (repository.full_name !== pin.slug || repository.id !== pin.repositoryId ||
      repository.owner?.id !== pin.ownerId || repository.private ||
      tag.ref !== `refs/tags/${pin.version}`) fail("Unexpected official repository or tag.");
  let object = tag.object;
  if (object?.type === "tag" && /^[a-f0-9]{40}$/.test(object.sha)) {
    const annotated = await json(`/git/tags/${object.sha}`);
    if (annotated.sha !== object.sha || annotated.tag !== pin.version) fail("Unexpected annotated tag.");
    object = annotated.object;
  }
  if (object?.type !== "commit" || object.sha !== pin.commit) fail("Unexpected release commit.");
  if (release.tag_name !== pin.version || release.html_url !== pin.releaseURL || release.draft !== false ||
      release.prerelease !== false || release.published_at?.slice(0, 10) !== pin.publishedDate ||
      !Array.isArray(release.assets) || release.assets.length !== 2) fail("Unexpected release metadata or assets.");
  for (const asset of [pin.archive, pin.checksum]) {
    const entries = release.assets.filter((entry) => entry.name === asset.name);
    const published = entries[0];
    if (entries.length !== 1 || published.browser_download_url !== asset.url ||
        published.state !== "uploaded" || published.size !== asset.size ||
        published.digest !== `sha256:${asset.sha256}`) fail(`Unapproved published asset: ${asset.name}.`);
  }
  const [archive, checksum] = await Promise.all([download(pin.archive, fetcher), download(pin.checksum, fetcher)]);
  if (!checksum.equals(Buffer.from(`${digest(archive)}  ${pin.archive.name}\n`))) fail("Checksum file disagrees with approved ZIP.");
  return { repository: pin.slug, version: pin.version, commit: pin.commit, archiveBytes: archive.length,
    archiveSha256: digest(archive), checksumBytes: checksum.length, checksumSha256: digest(checksum),
    publicationIntegrity: "verified against approved pin", publisherAuthentication: "not established" };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    console.log(JSON.stringify(await verifyPublicRelease(await readApprovedRelease()), null, 2));
  } catch (error) {
    console.error("Public release integrity check incomplete or failed:", error.message);
    process.exitCode = 1;
  }
}
