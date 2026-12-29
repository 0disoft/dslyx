import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  rmSync,
  existsSync,
  appendFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

export const integrity = (bytes) => "sha512-" + createHash("sha512").update(bytes).digest("base64");
// A failed repeat must not leave an earlier success discoverable by study report.
export function beginReceipt(target) {
  const receipt = join(target, "receipt.json");
  rmSync(receipt, { force: true });
  return receipt;
}

export function verifyCandidate(directory, commit, expected) {
  const pack = JSON.parse(readFileSync(join(directory, "candidate.json"), "utf8"));
  assert.equal(pack.commit, commit, "Candidate source revision differs");
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pack.version, version, "Candidate package version differs");
  assert.equal(pack.filename, "dslyx-" + version + ".tgz");
  const bytes = readFileSync(join(directory, pack.filename));
  assert.equal(bytes.length, pack.size);
  assert.equal(integrity(bytes), pack.integrity);
  if (expected) assert.equal(pack.integrity, expected);
  return pack;
}

if (import.meta.main) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  assert.equal(git("status", "--porcelain"), "", "Freeze only a clean checkout");
  const commit = git("rev-parse", "HEAD");
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const dir = resolve("artifacts/release", version, commit.slice(0, 12), "candidate");
  if (!existsSync(dir)) {
    const temp = mkdtempSync(join(tmpdir(), "dslyx-pack-"));
    try {
      const output = JSON.parse(
        execFileSync(
          process.execPath,
          [process.env.npm_execpath, "pack", "--ignore-scripts", "--json", "--pack-destination", temp],
          { encoding: "utf8" },
        ),
      );
      const pack = output.dslyx ?? output[0];
      assert.equal(pack.version, version);
      writeFileSync(join(temp, "candidate.json"), JSON.stringify({ ...pack, commit }, null, 2) + "\n");
      verifyCandidate(temp, commit);
      mkdirSync(resolve(dir, ".."), { recursive: true });
      mkdirSync(dir);
      for (const file of [pack.filename, "candidate.json"])
        copyFileSync(join(temp, file), join(dir, file));
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  const pack = verifyCandidate(dir, commit);
  console.log(dir, pack.integrity);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      "directory=" + dir + "\nintegrity=" + pack.integrity + "\n",
    );
}
