import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beginReceipt, verifyCandidate } from "./candidate.mjs";

export const checks = ["chromium", "firefox", "visual", "consumer", "hosts-pinned", "currency", "select-cost", "desktop-kit"];
export const conditions = [...Array.from({ length: 12 }, (_, i) => "W" + String(i + 1).padStart(2, "0")), "HC"];
const observations = ["normal", "selected", "disabled", "arrows", "enter", "escape", "save", "restart"];
const text = (s) => typeof s === "string" && s.trim().length > 0;
export function desktopPassed(r, digest) {
  return r.mode === "windows-desktop" && r.platform === "win32" && r.pluginSha256 === digest &&
    /^[a-f0-9]{64}$/.test(digest) && text(r.windows) && text(r.dsh) && text(r.contrastTheme) &&
    r.removed === true && r.restored === true && r.disposed === true &&
    Array.isArray(r.cases) && r.cases.length === conditions.length &&
    conditions.every(id => r.cases.some(c => c?.id === id && text(c.evidence) &&
      observations.every(k => c[k] === true)));
}

if (import.meta.main) {
  const [id, parent] = process.argv.slice(2);
  assert.ok(checks.includes(id), "Choose " + checks.join(", "));
  const git = (...args) => execFileSync("git", args, {encoding: "utf8"}).trim();
  const commit = git("rev-parse", "HEAD");
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const target = resolve("artifacts/release", manifest.version, commit.slice(0, 12), id);
  const receipt = beginReceipt(target);
  assert.ok(process.env.DSLYX_CANDIDATE && process.env.DSLYX_INTEGRITY,
    "Run npm run --silent freeze and export DSLYX_CANDIDATE and DSLYX_INTEGRITY first.");
  const dir = resolve(process.env.DSLYX_CANDIDATE);
  const verify = () => {
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(git("rev-parse", "HEAD"), commit);
    return verifyCandidate(dir, commit, process.env.DSLYX_INTEGRITY);
  };
  const { version, filename, integrity, size } = verify();
  const base = { version, filename, integrity, size, commit, clean: true, frozen: true };
  mkdirSync(target, {recursive: true});
  // Check the exact runtime files exercised by source-based test drivers.
  const temp = mkdtempSync(join(tmpdir(), "dslyx-evidence-"));
  try {
    execFileSync("tar", ["-xzf", join(dir, filename), "-C", temp]);
    const packaged = JSON.parse(readFileSync(join(temp, "package/package.json"), "utf8"));
    assert.deepEqual(packaged.exports, manifest.exports, "Candidate exports differ");
    assert.deepEqual(packaged.bin, manifest.bin, "Candidate CLI differs");
    for (const folder of ["src", "playground", "templates", "bin"]) {
      for (const item of readdirSync(folder, {recursive: true, withFileTypes: true})) {
        if (!item.isFile()) continue;
        const path = join(item.parentPath, item.name);
        assert.ok(readFileSync(path).equals(readFileSync(join(temp, "package", path))), path);
      }
    }
  } finally {
    rmSync(temp, {recursive: true, force: true});
  }
  const rc = resolve("fixtures/hosts/rc/node_modules/.bin/dsh");
  const commands = {
    chromium: ["test:preview", "chromium"], firefox: ["test:preview", "firefox"],
    visual: ["test:visual"], consumer: ["test:visual:consumer", "--full"],
    "hosts-pinned": ["test:hosts", "pinned"], "desktop-kit": ["test:desktop", rc],
    currency: ["test:pilot:select", rc, resolve(parent ?? "..", "dsh-ci-diet")],
    "select-cost": ["bench:select", rc, resolve(parent ?? "..")],
  };
  const [script, ...args] = commands[id];
  const output = execFileSync(process.execPath, [process.env.npm_execpath, "run", script, "--", ...args],
    {encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 8 * 1024 * 1024});
  console.log(output);
  verify();
  const result = { ...base, mode: id, passed: true };
  if (id === "desktop-kit") {
    const digest = output.trim().split(/\s+/).at(-1);
    assert.match(digest, /^[a-f0-9]{64}$/);
    result.pluginSha256 = digest;
    const form = { ...base, mode: "windows-desktop", platform: "win32", pluginSha256: digest,
      windows: "", dsh: "", contrastTheme: "", removed: null, restored: null, disposed: null,
      cases: conditions.map(id => ({id, evidence: "", ...Object.fromEntries(observations.map(k => [k, null]))})) };
    writeFileSync(join(target, "blank.json"), JSON.stringify(form, null, 2) + "\n");
  }
  if (id === "chromium" || id === "firefox") {
    const report = JSON.parse(readFileSync("artifacts/visual/preview-" + id + ".json"));
    assert.equal(report.engine, id);
    assert.equal(report.cases.length, 8);
    assert.ok(report.cases.every(c => c.ok === true));
    result.browser = report.version;
    result.cases = report.cases.map(c => c.state);
  }
  writeFileSync(receipt, JSON.stringify(result, null, 2) + "\n");
}
