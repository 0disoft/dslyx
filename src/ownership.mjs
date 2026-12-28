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
  return { format: 1, feature, persistent, generatedBy: version, files: Object.fromEntries(entries) };
}
