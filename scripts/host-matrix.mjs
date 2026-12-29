import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contracts } from "../src/compat.mjs";
import { observe, checkLifecycle } from "./host-lifecycle.mjs";

const mode = process.argv[2];
assert.ok(["pinned", "fresh"].includes(mode), "Choose pinned or fresh");
const pinned = mode === "pinned";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
mkdirSync("artifacts/hosts", { recursive: true });
const output = mkdtempSync("artifacts/hosts/" + mode + "-");
console.log("Host evidence:", output);

// npm can place a second Cordis underneath DSH. Follow the host's lookup order.
function versions(root) {
  const pkg = join(root, "node_modules/@deepseek-ai/dsh/package.json");
  const result = { dsh: read(pkg).version };
  for (const name of ["cordis", "cordis-plugin-timer", "dsh-hmr"]) {
    const id = "@deepseek-ai/" + name;
    const file = createRequire(pkg).resolve.paths(id)
      .map((dir) => join(dir, id, "package.json")).find(existsSync);
    assert.ok(file?.startsWith(root + "/"), "Dependency outside isolated profile: " + name);
    result[name] = read(file).version;
  }
  return result;
}

for (const key of ["alpha", "rc"]) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-host-" + key + "-"));
  const report = { mode, node: process.version, platform: process.platform, trials: [], ok: false };
  const source = join("fixtures/hosts", key);
  const lock = join(root, "package-lock.json");
  const manifest = join(root, "package.json");
  const file = join(output, key + ".json");
  const save = () => writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
  try {
    report.stage = "install";
    const { name, dependencies } = read(join(source, "package.json"));
    const version = dependencies["@deepseek-ai/dsh"];
    assert.ok(contracts.has(version));
    if (pinned) {
      copyFileSync(join(source, "package.json"), manifest);
      copyFileSync(join(source, "package-lock.json"), lock);
    } else {
      writeFileSync(manifest, JSON.stringify({ name, private: true, dependencies: { "@deepseek-ai/dsh": version } }));
    }
    execFileSync(process.execPath, [process.env.npm_execpath, pinned ? "ci" : "install",
      "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: root, timeout: 240000, stdio: "inherit" });
    report.lockSha256 = createHash("sha256").update(readFileSync(lock)).digest("hex");
    copyFileSync(lock, join(output, key + "-lock.json"));
    report.versions = versions(root);
    assert.equal(report.versions.dsh, version);
    console.log(key, report.versions);
    const host = [join(root, "node_modules/.bin/dsh")];
    for (const kind of pinned ? ["normal", "normal", "normal", "dispose", "register"] : ["normal"]) {
      report.stage = kind;
      const [cell] = await observe(host, kind);
      const { browser, stage, steps, status, slots, reason } = cell;
      report.trials.push({ kind, browser, stage, steps, status, slots, reason });
      console.log(key, report.trials.length, kind, browser, stage, status, reason ?? "");
      save();
      assert.equal(cell.version, version);
      checkLifecycle(cell, kind);
    }
    report.stage = "complete";
    report.ok = true;
  } catch (error) {
    console.error(key, report.stage, error.code ?? error.name);
    process.exitCode = 1;
  } finally {
    save();
    rmSync(root, { recursive: true, force: true });
  }
}
