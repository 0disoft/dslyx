import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { scaffold } from "../src/scaffold.mjs";

function cli(args) {
  const result = spawnSync(process.execPath, ["bin/dslyx.mjs", ...args], {
    encoding: "utf8",
    timeout: 60000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(result.stderr, "");
  return { exit: result.status, data: JSON.parse(result.stdout) };
}
function compare(dir) {
  const { exit, data } = cli(["verify", dir, "--json"]);
  const steps = data.stages.filter((s) => s.required);
  assert.deepEqual(
    steps.slice(0, 3).map((s) => s.id),
    ["doctor", "check", "inspect"],
  );
  for (const step of steps) {
    const single = cli(step.command.slice(1));
    assert.deepEqual(step.evidence, single.data);
    const unknown =
      (step.id === "doctor" && single.data.status === "unknown") ||
      (step.id === "inspect" && !single.data.entry);
    assert.equal(step.status, single.exit === 1 ? "fail" : unknown ? "unknown" : "pass");
    assert.equal(single.exit, step.status === "fail" ? 1 : 0);
  }
  assert.equal(
    exit,
    steps.some((s) => s.status === "fail") ? 1 : steps.some((s) => s.status === "unknown") ? 3 : 0,
  );
  console.log(dir, steps.map((s) => s.id + "=" + s.status).join(" "), exit);
}
const root = mkdtempSync(join(tmpdir(), "dslyx-parity-"));
try {
  for (const template of ["settings", "list", "custom"]) {
    const dir = join(root, "dsh-" + template);
    await scaffold("create", dir, template, true);
    compare(dir);
    if (template === "settings") {
      const manifest = join(dir, "package.json");
      writeFileSync(
        manifest,
        JSON.stringify({
          ...JSON.parse(readFileSync(manifest, "utf8")),
          dslyx: { surfaces: true },
        }),
      );
      compare(dir);
    }
  }
  for (const path of process.argv.slice(2)) compare(resolve(path));
} finally {
  rmSync(root, { recursive: true, force: true });
}
