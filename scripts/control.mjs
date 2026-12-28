import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export function missingTitle(source) {
  const key = '{t("panel.title")}';
  assert.equal(source.split(key).length, 2, "Expected one title expression");
  assert.ok(!source.includes("missing.title"));
  return source.replace(key, '{t("missing.title")}');
}

export function generate(root) {
  const cwd = join(root, "dsh-fixture");
  const run = (cmd, args, dir = cwd) =>
    execFileSync(cmd, args, {
      cwd: dir,
      encoding: "utf8",
      timeout: 180000,
      stdio: ["ignore", "pipe", "pipe"],
    });
  run(
    process.execPath,
    [resolve("node_modules/create-dsh-kit/index.mjs"), "dsh-fixture", "--author", "dslyx", "--yes"],
    root,
  );
  copyFileSync("fixtures/generated/package-lock.json", join(cwd, "package-lock.json"));
  run("npm", ["ci", "--ignore-scripts", "--no-fund", "--no-audit"]);
  return { cwd, run };
}

export function controls(root) {
  const { cwd, run } = generate(root);
  const path = join(cwd, "src/client/index.tsx");
  const source = readFileSync(path, "utf8");
  const verify = (variant) => {
    const start = performance.now();
    run("npm", ["run", "verify"]);
    console.log(variant, "verify exit 0", Math.round(performance.now() - start), "ms");
  };
  // Run the negative control first so the host always sees a clean, rebuilt fixture.
  writeFileSync(path, missingTitle(source));
  verify("missing.title");
  writeFileSync(path, source);
  verify("panel.title");
  assert.ok(!readFileSync(join(cwd, "lib/client.js"), "utf8").includes("missing.title"));
  return cwd;
}
