import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { missingTitle } from "./control.mjs";
import { scaffold } from "../src/scaffold.mjs";

const root = mkdtempSync(join(homedir(), ".dslyx-lookups-"));
function check(dir, status, ...options) {
  const result = spawnSync(process.execPath, ["bin/dslyx.mjs", "check", dir, "--json", ...options], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(result.status, status, result.stderr + result.stdout);
  return JSON.parse(result.stdout);
}
try {
  execFileSync(
    process.execPath,
    [resolve("node_modules/create-dsh-kit/index.mjs"), "dsh-fixture", "--author", "dslyx", "--yes"],
    { cwd: root },
  );
  const kit = join(root, "dsh-fixture");
  const path = join(kit, "src/client/index.tsx");
  const original = readFileSync(path, "utf8");
  writeFileSync(path, missingTitle(original));
  const baseline = check(kit, 1);
  const { playground, ...rest } = check(kit, 1, "--playground");
  assert.deepEqual(rest, baseline);
  const issue = playground.lookups.find((row) => row.key === "missing.title");
  console.log(issue);
  assert.equal(issue.status, "missing");
  assert.equal(issue.element, "h1");
  assert.equal(issue.showsKey, true);
  assert.equal(playground.screen, "main");
  assert.deepEqual(issue.diagnostics, ["missing-key"]);
  for (const k of ["line", "column", "file"]) assert.equal(issue[k], baseline.diagnostics[0][k]);
  assert.equal(playground.lookups.find((row) => row.key === "panel.title").status, "unverified");
  writeFileSync(path, original);
  const fixed = check(kit, 0, "--playground").playground;
  assert.equal(fixed.hash, playground.hash);
  assert.equal(fixed.lookups.find((r) => r.element === "h1").status, "translated");
  assert.ok(!fixed.lookups.some((r) => r.status === "missing"));
  writeFileSync(
    path,
    original.replace(
      '{t("panel.body")}',
      `{t(["panel","body"].join("."), {name:"PRIVATE_PARAM"})}
      {false && t("panel.title")}
      {t(["PRIVATE","INPUT"].join("_"))}`,
    ),
  );
  const dynamic = check(kit, 0, "--playground");
  assert.ok(dynamic.playground.lookups.some((r) => r.status === "dynamic" && r.key === "panel.body"));
  assert.ok(
    dynamic.playground.lookups.some((r) => r.dynamic && r.status === "missing" && r.key === null),
  );
  assert.equal(dynamic.playground.lookups.find((r) => r.status === "dynamic" && r.key === "panel.body").element, "p");
  assert.equal(dynamic.playground.lookups.find((r) => r.dynamic && r.status === "missing").element, "p");
  assert.doesNotMatch(JSON.stringify(dynamic), /PRIVATE/);
  assert.equal(
    dynamic.playground.lookups.filter((r) => r.key === "panel.title" && r.status === "unverified")
      .length,
    2,
  );
  const fallback = check(kit, 0, "--playground", "--locale", "ko").playground;
  assert.ok(fallback.lookups.some((r) => r.status === "fallback" && r.fallback === "en"));
  const dir = join(root, "dsh-demo");
  await scaffold("create", dir, "settings", true);
  const settings = join(dir, "dslyx/settings.mjs");
  writeFileSync(
    settings,
    readFileSync(settings, "utf8").replace(
      "const renderers = {};",
      `const renderers = {
    enabled({store,React}) {return React.createElement("strong",null,store.t("missing.renderer"));}
  };`,
    ),
  );
  const labels = check(dir, 0, "--playground", "--locale", "fr").playground;
  assert.equal(labels.screen, "settings.section");
  assert.ok(
    labels.lookups.some(
      (r) => r.file === "dslyx/settings.mjs" && r.key === "missing.renderer" && r.status === "missing",
    ),
  );
  assert.ok(labels.lookups.some((r) => r.key === "settings.mode" && r.fallback === "en"));
  assert.ok(labels.lookups.some((r) => r.key === "common.enabled" && r.status === "translated"));
  console.log(
    "Missing title, repair, unvisited call, fallback, dynamic privacy and settings labels passed",
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
