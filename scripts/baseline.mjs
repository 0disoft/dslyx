import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { controls } from "./control.mjs";
import { exercise } from "./host.mjs";

const hosts = process.argv.slice(2);
assert.ok(hosts.length, "Pass one or more paths to DSH executables");
const root = mkdtempSync(join(homedir(), ".dslyx-baseline-"));
try {
  const generated = controls(root);
  const source = readFileSync("fixtures/settings/client.js", "utf8");
  console.log("Manual settings", {
    lines: source.trimEnd().split("\n").length,
    bytes: Buffer.byteLength(source),
    gzip9: gzipSync(source, { level: 9 }).length,
  });
  for (const [index, path] of hosts.entries()) {
    const cli = resolve(path);
    const version = execFileSync(cli, ["--version"], {
      encoding: "utf8", cwd: root, env: { HOME: root, PATH: process.env.PATH },
    }).trim();
    const start = performance.now();
    const result = await exercise(cli, join(root, String(index)), generated);
    console.log(version, Math.round(performance.now() - start), "ms", result);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
