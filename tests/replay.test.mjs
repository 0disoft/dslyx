import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { readOptionalFile } from "../src/check-file.mjs";
import { replay } from "../src/replay.mjs";
import { definition, loadCase } from "../src/replay-case.mjs";

const folder = "docs/replay";
const examples = readdirSync(folder)
  .filter((f) => /^\d.*\.json$/.test(f))
  .sort();
assert.equal(examples.length, 10);
const totals = [1, 0, 2, 2, 2, 2, 3, 5, 5, 0];
for (const [index, name] of examples.entries()) {
  test(name + " is deterministic across ten fresh replays", async () => {
    const file = join(folder, name);
    let reference;
    for (let i = 0; i < 10; i++) {
      const report = await replay(file);
      assert.equal(report.status, "passed", JSON.stringify(report));
      assert.equal(report.operations, totals[index]);
      assert.doesNotMatch(JSON.stringify(report), /r-[\da-f]{8}-/);
      reference ??= report;
      assert.deepEqual(report, reference);
    }
    if (name === "08-move-edit.json") assert.deepEqual(reference.orders.rules, ["r2", "r1"]);
  });
}
function copy(t, example = 0) {
  const dir = mkdtempSync(join(tmpdir(), "dslyx-replay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(folder, dir, { recursive: true });
  const file = join(dir, examples[example]);
  const spec = JSON.parse(readFileSync(file));
  const save = () => writeFileSync(file, JSON.stringify(spec));
  return { dir, file, spec, save };
}
function cli(...args) {
  return spawnSync(process.execPath, ["bin/dslyx.mjs", "replay", ...args, "--json"], {
    encoding: "utf8",
  });
}
test("CLI reports the first bad expectation without running later applies", (t) => {
  const { file, spec, save } = copy(t);
  spec.steps.splice(1, 0, { action: "expect", field: "limit", value: "other" });
  save();
  const result = cli(file);
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.step, 2);
  assert.equal(report.reason, "expected-value");
  assert.equal(report.requests, 0);
  assert.equal(report.operations, 0);
});
test("an absent late input prevents any execution, even before an earlier mismatch", async (t) => {
  const { file, spec, save } = copy(t);
  spec.steps.unshift({ action: "expect", state: "conflict" });
  spec.steps.at(-1).value = "notRecorded";
  save();
  await assert.rejects(replay(file), /Step 4: Missing synthetic input/);
});
test("CLI fingerprint matches the definition and stale cases fail preflight", (t) => {
  const { file, dir, spec } = copy(t);
  const path = join(dir, spec.definition);
  const result = cli("--fingerprint", path);
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).fingerprint, spec.fingerprint);
  writeFileSync(path, readFileSync(path, "utf8").replace("max: 100", "max: 90"));
  const stale = cli(file);
  assert.equal(stale.status, 2);
  assert.match(JSON.parse(stale.stdout).error, /fingerprint mismatch/);
});
test("slow form is aborted with no retry or late save", async (t) => {
  const { file, spec, save } = copy(t);
  spec.scenario = "slow";
  spec.timeoutMs = 150;
  save();
  const report = await replay(file);
  assert.equal(report.reason, "timeout");
  assert.equal(report.step, 2);
  assert.equal(report.requests, 1);
  assert.equal(report.operations, 1);
  assert.equal(report.revision, 1);
});
test("input is pure data, not script, shell, URL, arbitrary path or a raw row key", (t) => {
  const { file, spec } = copy(t);
  const reject = (patch) => {
    writeFileSync(file, JSON.stringify({ ...spec, ...patch }));
    assert.throws(() => loadCase(file));
  };
  for (const action of ["eval", "exec", "goto", "constructor"])
    reject({ steps: [{ action }, ...spec.steps] });
  for (const fixture of [
    "../inputs.json",
    "/tmp/input.json",
    "https://example.org/x.json",
    "inputs.json;id",
  ])
    reject({ fixture });
  for (const patch of [
    { format: 2 },
    { surface: "other" },
    { scenario: "__proto__" },
    { command: "sh" },
    { steps: [{ action: "apply" }] },
  ])
    reject(patch);
  for (const step of [
    { action: "move", group: "rules", row: "r-not-a-real-id" },
    { action: "input", field: "limit", value: 42 },
    { action: "apply", script: "1+1" },
    { action: "expect", field: "enabled", value: "local" },
  ])
    reject({ steps: [step, ...spec.steps] });
});
test("fixture and definition symlinks cannot escape the case directory", (t) => {
  const { file, dir, spec } = copy(t);
  const outside = copy(t).dir;
  symlinkSync(outside, join(dir, "linked"), process.platform === "win32" ? "junction" : "dir");
  for (const key of ["definition", "fixture"]) {
    writeFileSync(file, JSON.stringify({ ...spec, [key]: "linked/" + spec[key] }));
    assert.throws(() => loadCase(file), /Unsafe directory/);
    writeFileSync(file, JSON.stringify(spec));
    if (process.platform === "win32") continue;
    const path = join(dir, spec[key]);
    rmSync(path);
    symlinkSync(join(outside, spec[key]), path);
    assert.throws(() => loadCase(file), /regular/);
    rmSync(path);
    cpSync(join(outside, spec[key]), path);
  }
});
test("definition expressions are never run and replay leaves inputs unchanged", async (t) => {
  const { file, dir, spec } = copy(t);
  const path = join(dir, spec.definition);
  const source = readFileSync(path, "utf8");
  const withThrow = 'throw Error("private");\n' + source;
  writeFileSync(path, withThrow);
  assert.equal((await replay(file)).status, "passed");
  assert.equal(readFileSync(path, "utf8"), withThrow);
  writeFileSync(path, "export const categories=run();");
  assert.throws(() => definition(path), /static/);
});
test("read-only cases cannot silently edit or submit", async (t) => {
  const { file, spec, save } = copy(t);
  spec.scenario = "readonly";
  save();
  const report = await replay(file);
  assert.equal(report.reason, "editing-blocked");
  assert.equal(report.operations, 0);
});

test("bounded reads count bytes across UTF-8 chunk boundaries and reject trailing data", (t) => {
  const { file } = copy(t);
  const text = "a".repeat(65535) + "한";
  const size = Buffer.byteLength(text);
  writeFileSync(file, text);
  assert.equal(readOptionalFile(file, size), text);
  assert.throws(() => readOptionalFile(file, size - 1), /File exceeds/);
});

test("replay accepts exactly 1 MiB and rejects one byte more for both JSON inputs", (t) => {
  const { dir, file, spec } = copy(t);
  for (const path of [file, join(dir, spec.fixture)]) {
    const original = readFileSync(path);
    const padded = Buffer.alloc(1024 * 1024, " ");
    original.copy(padded);
    writeFileSync(path, padded);
    assert.equal(loadCase(file).fingerprint, spec.fingerprint);
    writeFileSync(path, Buffer.concat([padded, Buffer.from(" ")]));
    assert.throws(() => loadCase(file), /up to 1 MiB/);
    writeFileSync(path, original);
  }
});

test("visual replay rejects unsupported steps before opening a project or browser", (t) => {
  const { spec, save, file } = copy(t, 7);
  spec.steps[2].before = "r1";
  save();
  const result = spawnSync(process.execPath,
    ["bin/dslyx.mjs", "visual", "--replay", file, "--json"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(JSON.parse(result.stdout).error, /Step 3: unsupported visual replay action add\.before.*dslyx replay/);
});

test("visual replay accepts conflict, peer review and last-save restore with matching definitions", async (t) => {
  const { prepareReplay } = await import("../playground/visual-replay.mjs");
  const { mkdirSync } = await import("node:fs");
  for (const index of [3, 4, 6]) {
    const { dir, file, spec } = copy(t, index);
    mkdirSync(join(dir, "dslyx"));
    cpSync(join(dir, spec.definition), join(dir, "dslyx/definition.mjs"));
    const replay = await prepareReplay(dir, file);
    assert.equal(replay.item.state.scenario, spec.scenario);
    assert.equal(typeof replay.run, "function");
  }
});

test("visual replay requires the project's own definition fingerprint", async (t) => {
  const { file, dir, spec } = copy(t);
  const { prepareReplay } = await import("../playground/visual-replay.mjs");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(dir, "dslyx"));
  writeFileSync(join(dir, "dslyx/definition.mjs"),
    readFileSync(join(dir, spec.definition), "utf8").replace("max: 100", "max: 90"));
  await assert.rejects(prepareReplay(dir, file), /same project definition fingerprint/);
});

test("replay updates visible targets after toggling a field and cancelling the draft", async (t) => {
  const { dir, file, spec, save } = copy(t);
  const path = join(dir, spec.definition);
  writeFileSync(path, readFileSync(path, "utf8").replace(
    'id: "limit",', 'id: "limit", when: { key: "enabled" },',
  ));
  spec.fingerprint = definition(path).fingerprint;
  const input = spec.steps[0];
  spec.steps.unshift(
    { action: "input", field: "enabled", input: "on" },
    input,
    { action: "cancel" },
  );
  save();
  const report = await replay(file);
  assert.equal(report.status, "failed");
  assert.equal(report.step, 4);
  assert.equal(report.reason, "inactive-target");
  assert.equal(report.requests, 0);
});

test("replay keeps empty groups selectable and checks visibility for the targeted row", async (t) => {
  const { dir, file, spec, save } = copy(t, 7);
  const path = join(dir, spec.definition);
  writeFileSync(path, readFileSync(path, "utf8").replace(
    'id: "score",',
    `id: "active", label: "Active", type: "toggle", default: false,
        binding: { key: "active", path: ["active"] },
      },
      {
        id: "score", when: { key: "active" },`,
  ));
  spec.fingerprint = definition(path).fingerprint;
  const score = spec.steps[5];
  spec.steps.splice(3, 4,
    { action: "input", field: "active", row: "r1", input: "on" },
    score,
    { ...score, row: "r2" },
  );
  save();
  const report = await replay(file);
  assert.equal(report.status, "failed");
  assert.equal(report.step, 6);
  assert.equal(report.reason, "inactive-target");
  assert.equal(report.requests, 0);
});

test("replay rejects input on a saved row pending removal before the next apply", async (t) => {
  const { file, spec, save } = copy(t, 8);
  spec.steps.splice(5, 0, { action: "input", field: "score", row: "r1", input: "score" });
  save();
  const report = await replay(file);
  assert.equal(report.status, "failed");
  assert.equal(report.step, 6);
  assert.equal(report.reason, "inactive-target");
  assert.equal(report.requests, 1);
  assert.equal(report.operations, 3);
});

test("replay follows the first visible category until a tab is explicitly chosen", async (t) => {
  const { dir, file, spec, save } = copy(t);
  const path = join(dir, spec.definition);
  const [general, rules] = definition(path).categories;
  const categories = [{ ...rules, when: { key: "enabled" } }, general];
  writeFileSync(path, "export const categories = " + JSON.stringify(categories) + ";");
  spec.fingerprint = definition(path).fingerprint;
  const enable = { action: "input", field: "enabled", input: "on" };
  spec.steps = [
    { action: "select", category: "general" },
    enable,
    { action: "expect", category: "rules" },
    { action: "select", category: "general" },
    { action: "cancel" },
    enable,
    { action: "expect", category: "general", state: "draft", operations: 0 },
  ];
  save();
  const report = await replay(file);
  assert.equal(report.status, "passed", JSON.stringify(report));
});

test("diagnostic-only editor states cannot be asserted as completed replay steps", (t) => {
  const { file, spec, save } = copy(t);
  for (const state of ["saving", "unavailable"]) {
    spec.steps.at(-1).state = state;
    save();
    assert.throws(() => loadCase(file), /Invalid editor state/);
  }
});

test("adding after removal keeps surviving aliases and addresses the new row independently", async (t) => {
  const { dir, file, spec, save } = copy(t, examples.indexOf("09-remove.json"));
  const fixture = join(dir, spec.fixture);
  const inputs = JSON.parse(readFileSync(fixture, "utf8"));
  writeFileSync(fixture, JSON.stringify({ ...inputs, defaultScore: 1 }));
  spec.steps.push(
    { action: "add", group: "rules" },
    { action: "input", field: "score", row: "r3", input: "score" },
    { action: "apply" },
    { action: "expect", group: "rules", order: ["r2", "r3"], state: "ready" },
    { action: "expect", field: "score", row: "r3", value: "score", explicit: true },
    { action: "expect", field: "score", row: "r2", value: "defaultScore", explicit: true },
    { action: "expect", state: "ready", operations: 8, requests: 3 },
  );
  save();
  const report = await replay(file);
  assert.equal(report.status, "passed", JSON.stringify(report));
  assert.deepEqual(report.orders.rules, ["r2", "r3"]);
});
