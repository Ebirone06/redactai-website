import { readFile } from "node:fs/promises";

export function approvedRelease(pin) {
  const require = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  require(pin?.owner === "Ebirone06" && pin.repository === "redactai-app" &&
    pin.repositoryId === 1501492204 && pin.ownerId === 221956169 &&
    pin.origin === "https://github.com", "Unapproved GitHub repository.");
  require(/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(pin.version) &&
    /^[a-f0-9]{40}$/.test(pin.commit) && /^\d{4}-\d{2}-\d{2}$/.test(pin.publishedDate),
  "Invalid release identity.");
  const date = new Date(pin.publishedDate);
  require(!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === pin.publishedDate,
    "Invalid release date.");
  for (const [asset, name] of [[pin.archive, "redactai-linux-source.zip"], [pin.checksum, "redactai-linux-source.zip.sha256"]]) {
    require(asset?.name === name && Number.isSafeInteger(asset.size) && asset.size > 0 &&
      asset.size <= 32 * 1024 * 1024 && /^[a-f0-9]{64}$/.test(asset.sha256), "Invalid release asset pin.");
  }
  require(pin.authenticity === "checksum-only" || pin.authenticity === "attestation-required", "Invalid assurance policy.");
  const slug = `${pin.owner}/${pin.repository}`;
  const repositoryURL = `${pin.origin}/${slug}`;
  const releasesURL = `${repositoryURL}/releases`;
  const download = `${releasesURL}/download/${pin.version}`;
  return {
    ...pin, slug, repositoryURL, releasesURL, releaseURL: `${releasesURL}/tag/${pin.version}`,
    archive: { ...pin.archive, url: `${download}/${pin.archive.name}` },
    checksum: { ...pin.checksum, url: `${download}/${pin.checksum.name}` },
    date: new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(date),
  };
}

export async function readApprovedRelease() {
  return approvedRelease(JSON.parse(await readFile(new URL("./release.config.json", import.meta.url))));
}
