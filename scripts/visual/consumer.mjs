import { checkReplay } from "./replay.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { verifyCandidate } from "../candidate.mjs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";

const root = mkdtempSync(join(homedir(), "dslyx-consumer-"));
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: root, encoding: "utf8" });
const npm = (...args) => run("npm", ...args, "--no-audit", "--no-fund", "--ignore-scripts");
const cli = join(root, "node_modules/dslyx/bin/dslyx.mjs");
const dir = join(root, "dsh-demo");
function visual(expected, ...args) {
  const result = spawnSync(process.execPath, [cli, "visual", dir, "--json", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 480000,
  });
  assert.equal(
    result.status,
    expected,
    result.stderr +
      (result.status === 1
        ? JSON.stringify(
            JSON.parse(result.stdout)
              .cases.filter((c) => !c.ok)
              .slice(0, 4),
          )
        : result.stdout.slice(0, 1500)),
  );
  return JSON.parse(result.stdout);
}
try {
  const frozen = process.env.DSLYX_CANDIDATE;
  const filename = frozen
    ? verifyCandidate(
        frozen,
        execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
        process.env.DSLYX_INTEGRITY,
      ).filename
    : execFileSync("npm", ["pack", "--silent", "--ignore-scripts", "--pack-destination", root], {
        encoding: "utf8",
      }).trim();
  writeFileSync(join(root, "package.json"), '{"private":true}');
  npm("install", resolve(frozen || root, filename));
  run(process.execPath, cli, "create", dir, "--template", "settings");
  assert.ok(!existsSync(join(root, "node_modules/playwright-core")));
  assert.match(visual(2).error, /playwright-core/);
  npm("install", "playwright-core@1.66.1");
  const example = visual(0);
  assert.equal(example.cases.length, 3);
  assert.equal(example.failed, 0);
  console.log("Installed package: 3 representative cases passed");
  const definition = join(dir, "dslyx/definition.mjs");
  checkReplay(dir, run(process.execPath, cli, "replay", "--fingerprint", definition).trim(), visual);
  const source = readFileSync(definition, "utf8");
  const fixed = source.replace(
    "items: [",
    `items: [
      { id: "fixed", binding:{key:"fixed",path:["fixed"]}, label: "settings.mode", type: "select", default: "auto",
        options: [{value:"auto", label:"common.auto"}] },`,
  );
  assert.notEqual(source, fixed);
  writeFileSync(definition, fixed);
  assert.equal(visual(0, "--case", "en-760-light-conflict").failed, 0);
  writeFileSync(definition, source);
  if (process.argv.includes("--full")) {
    const all = visual(0, "--full");
    assert.equal(all.cases.length, 120);
    assert.equal(new Set(all.cases.map((c) => c.id)).size, 120);
    assert.equal(all.failed, 0);
    console.log("120 consumer cases passed");
  }
  const path = join(dir, "dslyx/settings.mjs");
  const good = readFileSync(path, "utf8");
  for (const [code, css] of [
    ["language-alignment", 'select[data-dslyx-select=language] option[lang=hi]{padding-top:22px!important}'],
    ["option-contrast", "select[data-dslyx-select=field] option{color:white!important;background:white!important}"],
    ["covered", ".dslyx-actions>button:last-child{pointer-events:none}"],
    [
      "clipped",
      ".dslyx-actions>button:last-child{max-width:14px;overflow:hidden;white-space:nowrap}",
    ],
    ["overflow", ".dslyx-page{min-width:1400px!important}"],
  ]) {
    writeFileSync(
      path,
      good +
        `\nconst style=document.createElement("style");style.textContent=${JSON.stringify(css)};document.head.append(style);`,
    );
    const report = visual(1, "--case", example.cases[0].id, "--out", root);
    const [failure] = report.cases;
    assert.equal(report.failed, 1);
    assert.equal(failure.issue.code, code, JSON.stringify(failure));
    assert.equal(failure.hash, example.cases[0].hash);
    assert.ok(failure.issue.selector);
    if (code === "option-contrast") {
      assert.equal(failure.issue.ratio, 1);
      assert.equal(failure.issue.reason, "low-contrast");
      assert.equal(failure.issue.color, failure.issue.backgroundColor);
      assert.equal(failure.issue.colorScheme, "light");
    }
    if (code === "covered")
      assert.equal(failure.issue.selector, ".dslyx-actions > button:last-of-type");
    assert.ok(existsSync(join(report.output, failure.screenshot)));
    assert.deepEqual(JSON.parse(readFileSync(join(report.output, "report.json"), "utf8")), report);
    console.log("Detected", code, failure.id, failure.issue.selector);
  }
  writeFileSync(
    path,
    good +
      `\ndocument.addEventListener("focusin",e=>{if(e.target.matches(".dslyx-actions>button:last-child"))e.target.blur()});`,
  );
  const focus = visual(1, "--case", example.cases[0].id);
  assert.equal(focus.cases[0].issue.code, "focus");
  writeFileSync(
    path,
    good +
      `\nconst style=document.createElement("style");style.textContent=".dslyx-actions:has([role=alert]) > button:last-child{pointer-events:none}";document.head.append(style);`,
  );
  const conflict = visual(1, "--case", "fr-320-dark-conflict");
  assert.equal(conflict.cases[0].issue.stage, "conflict");
  assert.equal(conflict.cases[0].issue.code, "covered");
  writeFileSync(path, good);
  assert.equal(visual(0, "--case", example.cases[0].id).failed, 0);
} finally {
  rmSync(root, { recursive: true, force: true });
}
