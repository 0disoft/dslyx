import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
export const version = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
export const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const recordPath = (feature) => ".dslyx/" + feature + ".json";
export const owner = (file) => (file.startsWith("dslyx/vendor/") ? "vendor" : "user");

export function record(feature, persistent, files) {
  const entries = Object.entries(files).map(([file, content]) => {
    const sha256 = digest(content);
    return [file, { owner: owner(file), original: sha256, sha256, version }];
  });
  return {
    format: 1,
    feature,
    persistent,
    generatedBy: version,
    files: Object.fromEntries(entries),
  };
}

export const isDigest = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);

export function validateRecord(data, feature) {
  if (
    !data ||
    data.format !== 1 ||
    data.feature !== feature ||
    typeof data.generatedBy !== "string" ||
    typeof data.persistent !== "boolean" ||
    (data.persistent && feature !== "settings") ||
    !data.files ||
    Array.isArray(data.files) ||
    typeof data.files !== "object"
  )
    throw Error("Invalid generation record: " + feature);
  for (const [file, entry] of Object.entries(data.files)) {
    if (
      entry?.owner !== owner(file) ||
      !isDigest(entry.original) ||
      !isDigest(entry.sha256) ||
      typeof entry.version !== "string"
    )
      throw Error("Invalid generation record for " + file);
  }
}
