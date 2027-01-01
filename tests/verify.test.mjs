import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  cpSync,
  appendFileSync,
  renameSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { scaffold } from "../src/scaffold.mjs";
import { verify } from "../src/verify.mjs";
import { generate } from "../src/generate.mjs";
import { surfaceObservations } from "../src/compat.mjs";

const stage = (result, id) => result.stages.find((s) => s.id === id);
function cli(expected, ...args) {
  const child = spawnSync(process.execPath, ["bin/dslyx.mjs", "verify", ...args, "--json"], {
    encoding: "utf8",
    timeout: 20000,
  });
  const data = JSON.parse(child.stdout);
  assert.equal(child.status, expected, child.stderr + child.stdout.slice(0, 400));
  assert.equal(data.exitCode, expected);
  assert.equal(data.schemaVersion, 1);
  if (expected === 2) assert.match(child.stderr, /\S/);
  return data;
}
async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-verify-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "dsh-demo");
  await scaffold("create", dir, "settings", true);
  const file = join(dir, "dslyx/definition.mjs"),
    manifest = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  return { root, dir, file, manifest, pkg };
}
test("default verifies source without loading plugin, npm, preview or host", async (t) => {
  const { dir, root, pkg, manifest } = await setup(t);
  const marker = join(root, "executed");
  const body =
    'import {writeFileSync} from "node:fs"; writeFileSync(' + JSON.stringify(marker) + ',"oops");';
  for (const file of ["client.mjs", "index.js", "build.mjs"])
    appendFileSync(join(dir, file), "\n" + body);
  pkg.scripts = { preinstall: "node index.js", test: "node index.js", build: "node index.js" };
  writeFileSync(manifest, JSON.stringify(pkg));
  const data = cli(0, dir);
  assert.deepEqual(
    data.stages.filter((s) => s.required).map((s) => s.id),
    ["doctor", "check", "inspect"],
  );
  for (const id of ["generate", "schema", "replay", "compat"]) {
    const step = stage(data, id);
    assert.equal(step.status, "skipped");
    assert.equal(step.evidence, null);
    assert.equal(step.command, null);
  }
  assert.equal(existsSync(marker), false);
});
test("generate plan stays read-only and reports ownership conflicts", async (t) => {
  const { dir, manifest, pkg } = await setup(t);
  writeFileSync(manifest, JSON.stringify({ ...pkg, dslyx: { surfaces: true } }));
  const module = join(dir, "dslyx/surfaces.mjs");
  const plan = stage(await verify([dir]), "generate");
  assert.equal(plan.status, "pass");
  assert.equal(plan.evidence.written, 0);
  assert.equal(existsSync(module), false);
  writeFileSync(module, "// mine");
  const result = await verify([dir]);
  assert.equal(result.exitCode, 1);
  assert.equal(stage(result, "generate").status, "fail");
  assert.equal(readFileSync(module, "utf8"), "// mine");
});
test("compare equivalent scopes and retain failures alongside unknowns and execution errors", async (t) => {
  const { dir, file, root } = await setup(t);
  const previous = join(root, "before.mjs");
  cpSync(file, previous);
  for (const input of [dir, previous]) {
    const r = await verify([dir, "--previous", input]);
    assert.equal(stage(r, "schema").evidence.status, "unchanged");
    assert.equal(r.exitCode, 0);
  }
  const host = ["--host", previous, "--run", "--trust-build"];
  const uncertain = cli(3, dir, ...host);
  assert.equal(stage(uncertain, "compat").status, "unknown");
  writeFileSync(file, readFileSync(file, "utf8").replace("max: 100", "max: 20"));
  const args = [dir, ...host, "--previous", previous];
  const failed = cli(1, ...args);
  assert.equal(stage(failed, "schema").status, "fail");
  const error = cli(2, ...args, "--replay", join(root, "missing.json"));
  assert.equal(stage(error, "schema").status, "fail");
  assert.equal(stage(error, "compat").status, "unknown");
  assert.ok(stage(error, "replay").error);
});
test("replay cases run independently with stable ids and reproducing argv", async (t) => {
  const { dir, root } = await setup(t);
  const copy = join(root, "cases");
  cpSync("docs/replay", copy, { recursive: true });
  const file = join(copy, "01-save.json");
  const spec = JSON.parse(readFileSync(file, "utf8"));
  spec.steps.at(-1).operations = 2;
  writeFileSync(file, JSON.stringify(spec));
  const result = cli(1, dir, "--replay", file, "--replay", "docs/replay/02-cancel.json");
  assert.equal(stage(result, "replay").status, "fail");
  assert.equal(stage(result, "replay").evidence.step, 3);
  assert.equal(stage(result, "replay-2").status, "pass");
  assert.deepEqual(stage(result, "replay-2").command, [
    "dslyx",
    "replay",
    resolve("docs/replay/02-cancel.json"),
    "--json",
  ]);
});
test("host flags require explicit trust, refuse writes and keep JSON on argument errors", async (t) => {
  const { dir } = await setup(t);
  for (const args of [
    ["--host", "dsh"],
    ["--run"],
    ["--trust-build"],
    ["--timeout", "100"],
    ["--write"],
    ["--previous", "a", "--previous", "b"],
  ])
    await assert.rejects(verify([dir, ...args]));
  const error = cli(2, dir, "--host", "dsh", "--run");
  assert.equal(error.stages.length, 1);
  assert.match(stage(error, "input").error, /trust-build/);
});

test("file comparison cannot follow a linked settings directory or drop later results", async (t) => {
  const { dir, root } = await setup(t);
  const linked = join(dir, "dslyx"),
    outside = join(root, "external");
  renameSync(linked, outside);
  symlinkSync(outside, linked, process.platform === "win32" ? "junction" : "dir");
  const result = cli(
    2,
    dir,
    "--previous",
    "templates/definition.mjs",
    "--replay",
    "docs/replay/01-save.json",
  );
  assert.match(stage(result, "schema").error, /Unsafe directory/);
  assert.equal(stage(result, "schema").evidence, null);
  assert.equal(stage(result, "replay").status, "pass");
});

async function surfaceProject(t) {
  const { dir, manifest, pkg, root } = await setup(t);
  writeFileSync(manifest, JSON.stringify({ ...pkg, dslyx: { surfaces: true } }));
  const addPair = (id) => {
    const path = join(dir, "surfaces", id);
    mkdirSync(path, { recursive: true });
    const view = "export default function View(){return null}";
    writeFileSync(join(path, "sidebar.tsx"), "export const meta={};" + view);
    writeFileSync(join(path, "main.tsx"), view);
  };
  addPair("alpha");
  const file = join(dir, "client.mjs");
  const original = readFileSync(file, "utf8");
  const mount = (code) =>
    writeFileSync(
      file,
      'import {mountSurfaces} from "./dslyx/surfaces.mjs";\n' +
        original.replace("mount(ctx", code + "\nmount(ctx"),
    );
  return { dir, root, addPair, mount };
}
const strict = "--strict-surfaces";
const call = "mountSurfaces(ctx, React);";

test("a plan, generated files and unused imports do not prove a connection", async (t) => {
  const { dir, root, mount } = await surfaceProject(t);
  const file = join(dir, "dslyx/surfaces.mjs");
  const plan = await verify([dir, strict]);
  assert.equal(plan.exitCode, 3);
  assert.equal(existsSync(file), false);
  generate(dir, { write: true });
  const marker = join(root, "executed");
  mount("if (enabled) " + call);
  appendFileSync(
    join(dir, "client.mjs"),
    '\nimport {writeFileSync} from "node:fs"; writeFileSync(' +
      JSON.stringify(marker) +
      ',"oops");',
  );
  const result = cli(3, dir, strict);
  assert.equal(existsSync(marker), false);
  assert.equal(stage(result, "connections").status, "unknown");
  mount("");
  const normal = cli(0, dir);
  assert.equal(stage(normal, "generate").status, "pass");
  assert.equal(stage(normal, "connections").required, false);
  const incomplete = stage(cli(3, dir, strict), "connections");
  assert.equal(incomplete.required, true);
  assert.deepEqual(
    incomplete.evidence.slots.map((s) => s.reason),
    ["mount-unverified", "mount-unverified"],
  );
  assert.deepEqual(incomplete.command, ["dslyx", "verify", dir, strict, "--json"]);
});

test("one old pair cannot confirm a second pair, even with the same slot names", async (t) => {
  const { dir, addPair, mount } = await surfaceProject(t);
  generate(dir, { write: true });
  mount(call);
  addPair("beta");
  const partial = await verify([dir, strict]);
  assert.equal(partial.exitCode, 3);
  const rows = stage(partial, "connections").evidence.slots;
  assert.deepEqual(
    rows.map((s) => [s.id, s.source.length]),
    [
      ["alpha", 1],
      ["alpha", 1],
      ["beta", 0],
      ["beta", 0],
    ],
  );
  assert.equal(
    rows.some((s) => s.id === "beta" && s.status === "pass"),
    false,
  );
  generate(dir, { write: true });
  const linked = cli(0, dir, strict);
  const step = stage(linked, "connections");
  assert.equal(step.status, "pass");
  assert.equal(step.evidence.slots.length, 4);
  for (const row of step.evidence.slots) {
    assert.equal(row.source[0].file, "dslyx/surfaces.mjs");
    assert.ok(row.source[0].line > 0);
    assert.deepEqual(row.hosts, []);
  }
  const unsupported = await verify([
    dir,
    strict,
    "--host",
    join(dir, "client.mjs"),
    "--run",
    "--trust-build",
  ]);
  assert.equal(unsupported.exitCode, 3);
  assert.equal(stage(unsupported, "connections").evidence.slots[0].reason, "runtime-unverified");
  mount(call + call);
  assert.equal(cli(1, dir, strict).stages.find((s) => s.id === "connections").status, "fail");
  mount(call);
  appendFileSync(join(dir, "dslyx/surfaces.mjs"), "// edited");
  assert.equal(stage(cli(1, dir, strict), "connections").status, "fail");
});

test("runtime evidence must match both keys and complete every lifecycle per host", () => {
  const row = {
    slot: "main",
    id: "a",
    count: 1,
    attempts: 1,
    visible: true,
    afterDispose: 0,
    afterReregister: 1,
  };
  const cell = { status: "passed", slots: [row] };
  const results = surfaceObservations(
    [
      cell,
      {
        ...cell,
        slots: [
          { ...row, slot: "sidebar.panellist" },
          { ...row, id: "b" },
        ],
      },
      { ...cell, status: "unverified" },
      { ...cell, slots: [{ ...row, afterDispose: 1 }] },
      { ...cell, slots: [{ ...row, attempts: 2 }] },
    ],
    "main",
    "a",
  );
  assert.deepEqual(
    results.map((r) => r.status),
    ["pass", "unknown", "unknown", "unknown", "fail"],
  );
});

test("baseline keeps existing errors, ignores movement and counts repeated sites", async (t) => {
  const { root, dir } = await setup(t);
  const file = join(dir, "review.js");
  const setupText = 'ctx.locale.register("demo", {en:{title:"Title"},ko:{}});\n';
  const call = 'ctx.locale.bind("demo")("title");\n';
  writeFileSync(file, setupText + call);
  const saved = join(root, "previous.json");
  const before = cli(1, dir);
  writeFileSync(saved, JSON.stringify(before));
  const compare = () => verify([dir, "--baseline", saved]);
  writeFileSync(file, "\n\n" + setupText + call);
  const moved = cli(1, dir, "--baseline", saved);
  const comparison = stage(moved, "comparison");
  assert.equal(comparison.status, "pass");
  assert.deepEqual(comparison.evidence.counts.error, { existing: 1, added: 0, resolved: 0 });
  const row = comparison.evidence.groups.find((g) => g.key === "title" && g.locale === "ko");
  assert.equal(row.before[0].line + 2, row.after[0].line);
  assert.equal(stage(moved, "check").evidence.errors, 1);
  assert.deepEqual(stage(moved, "check").evidence, stage(await verify([dir]), "check").evidence);
  writeFileSync(file, setupText + call.repeat(3));
  const more = stage(await compare(), "comparison");
  assert.equal(more.status, "fail");
  assert.deepEqual(more.evidence.counts.error, { existing: 1, added: 2, resolved: 0 });
  writeFileSync(saved, JSON.stringify(await compare()));
  writeFileSync(file, setupText + call);
  const fewer = stage(await compare(), "comparison");
  assert.deepEqual(fewer.evidence.counts.error, { existing: 1, added: 0, resolved: 2 });
  writeFileSync(file, setupText.replace("ko:{}", 'ko:{title:"제목"}') + call);
  const fixed = await compare();
  assert.equal(fixed.exitCode, 0);
  assert.deepEqual(stage(fixed, "comparison").evidence.counts.error, {
    existing: 0,
    added: 0,
    resolved: 3,
  });
});

test("diagnostic identity includes path, key, locale, namespace and rule", async (t) => {
  const { root, dir } = await setup(t);
  const file = join(dir, "case.js");
  const saved = join(root, "old.json");
  const original = 'ctx.locale.register("demo", {en:{title:"{name}"},ko:{}});';
  writeFileSync(file, original);
  writeFileSync(saved, JSON.stringify(await verify([dir])));
  for (const variant of [
    original.replace("title", "heading"),
    original.replace("ko", "fr"),
    original.replace("demo", "other"),
    original.replace("ko:{}", 'ko:{title:"제목"}'),
    original,
  ]) {
    writeFileSync(file, variant);
    if (variant === original) renameSync(file, join(dir, "moved.js"));
    const result = await verify([dir, "--baseline", saved]);
    assert.deepEqual(
      stage(result, "comparison").evidence.counts.error,
      { existing: 0, added: 1, resolved: 1 },
      variant,
    );
  }
});

test("refuse mismatched reports, retain unknowns and reject damaged evidence", async (t) => {
  const { root, dir, manifest, pkg } = await setup(t);
  const file = join(root, "baseline.json");
  const before = await verify([dir]);
  const compare = async (data, ...flags) => {
    writeFileSync(file, JSON.stringify(data));
    return verify([dir, "--baseline", file, ...flags]);
  };
  for (const [data, reason] of [
    [{ ...before, schemaVersion: 2 }, "schema-version-mismatch"],
    [{ ...before, toolVersion: "1.17.0" }, "tool-version-mismatch"],
    [{ ...before, toolVersion: undefined }, "tool-version-mismatch"],
    [{ ...before, scope: undefined }, "scope-mismatch"],
  ]) {
    const result = await compare(data);
    assert.equal(result.exitCode, 3);
    assert.deepEqual(stage(result, "comparison").evidence, { reason });
  }
  assert.equal(
    stage(await compare(before, "--strict-surfaces"), "comparison").evidence.reason,
    "scope-mismatch",
  );
  writeFileSync(manifest, JSON.stringify({ ...pkg, name: "other" }));
  assert.equal(stage(await compare(before), "comparison").evidence.reason, "scope-mismatch");
  writeFileSync(manifest, JSON.stringify(pkg));
  writeFileSync(join(dir, "dslyx.json"), JSON.stringify({ allowDynamic: ["someKey"] }));
  assert.equal(stage(await compare(before), "comparison").evidence.reason, "scope-mismatch");
  rmSync(join(dir, "dslyx.json"));
  const damaged = structuredClone(before);
  stage(damaged, "check").evidence.errors++;
  assert.equal((await compare(damaged)).exitCode, 2);
  assert.equal(stage(await compare(before), "comparison").status, "pass");
  await assert.rejects(verify([dir, "--baseline", file, "--baseline", file]), /baseline/);
  const client = join(dir, "client.mjs");
  const code = readFileSync(client, "utf8");
  writeFileSync(client, code.replace("mount(ctx", "if (enabled) mount(ctx"));
  const pending = await compare(before);
  assert.equal(pending.exitCode, 3);
  assert.equal(stage(pending, "comparison").status, "unknown");
  assert.ok(stage(pending, "comparison").evidence.unknown.after.includes("doctor"));
  writeFileSync(client, code);
  assert.equal((await compare(pending)).exitCode, 3);
});

test("new warnings are reported separately and do not fail checks", async (t) => {
  const { dir, root } = await setup(t);
  const file = join(root, "before.json");
  writeFileSync(file, JSON.stringify(await verify([dir])));
  writeFileSync(join(dir, "warn.js"), 'ctx.locale.bind("demo")(someKey);');
  const after = await verify([dir, "--baseline", file]);
  assert.equal(after.exitCode, 0);
  assert.equal(stage(after, "comparison").evidence.counts.warning.added, 1);
  assert.equal(stage(after, "comparison").evidence.counts.error.added, 0);
  writeFileSync(file, "{");
  const invalid = await verify([dir, "--baseline", file]);
  assert.equal(invalid.exitCode, 2);
  assert.equal(stage(invalid, "check").status, "pass");
  assert.ok(stage(invalid, "comparison").error);
});

test("strict verification cannot confirm mounts after a conditional exit", async (t) => {
  const { dir, mount } = await surfaceProject(t);
  generate(dir, { write: true });
  for (const guard of [
    "switch (mode) { case 1: return; }",
    "for (const item of items) { if (item) return; }",
    "try { if (disabled) return; } finally { cleanup(); }",
    "{ if (disabled) return; }",
  ]) {
    mount(guard + call);
    const result = await verify([dir, strict]);
    assert.equal(stage(result, "connections").status, "unknown", guard);
    assert.equal(result.exitCode, 3);
  }
});

test("a missing React argument does not establish generated component wiring", async (t) => {
  const { dir, mount } = await surfaceProject(t);
  generate(dir, { write: true });
  for (const invocation of ["mountSurfaces(ctx);", "mountSurfaces(ctx, null);"]) {
    mount(invocation);
    const result = await verify([dir, strict]);
    assert.equal(stage(result, "connections").status, "unknown", invocation);
    assert.equal(result.exitCode, 3);
  }
});

const changeSet = (result) => stage(result, "comparison").evidence.stageChanges;
const detail = (result, id) => stage(changeSet(result), id);

test("stage changes separate a new schema regression from an existing check failure", async (t) => {
  const { root, dir, file } = await setup(t);
  const saved = join(root, "baseline.json"),
    prior = join(root, "prior.mjs");
  cpSync(file, prior);
  const source = readFileSync(file, "utf8");
  const review = join(dir, "review.js");
  writeFileSync(
    review,
    'ctx.locale.register("demo", {en:{title:"raw-secret-text"},ko:{}});\nctx.locale.bind("demo")("title");',
  );
  const args = [dir, "--previous", prior];
  const before = cli(1, ...args);
  writeFileSync(saved, JSON.stringify(before));
  writeFileSync(file, source.replace("max: 100", "max: 21"));
  const flags = [...args, "--baseline", saved];
  const plain = cli(1, ...flags);
  assert.equal(changeSet(plain), undefined);
  const next = cli(1, ...flags, "--stage-changes");
  assert.equal(stage(next, "comparison").status, "pass");
  assert.equal(stage(next, "schema").status, "fail");
  assert.deepEqual(detail(next, "check").counts, { existing: 1, added: 0, resolved: 0 });
  assert.equal(detail(next, "check").groups[0].file, "review.js");
  assert.deepEqual(detail(next, "schema").groups, [
    {
      file: "dslyx/definition.mjs",
      code: "range-narrowed",
      target: "limit",
      before: 0,
      after: 1,
      existing: 0,
      added: 1,
      resolved: 0,
    },
  ]);
  for (const id of ["compat", "replay"]) assert.equal(detail(next, id).status, "skipped");
  const summary = JSON.stringify(changeSet(next));
  assert.ok(!summary.includes(root));
  assert.ok(!summary.includes("raw-secret-text"));
  assert.ok(!summary.includes('"max"'));
  writeFileSync(saved, JSON.stringify(next));
  writeFileSync(file, source);
  rmSync(review);
  const fixed = cli(0, ...flags, "--stage-changes");
  for (const id of ["check", "schema"]) assert.equal(detail(fixed, id).counts.resolved, 1);
  writeFileSync(prior, source.replace("max: 100", "max: 101"));
  const mismatch = cli(1, ...flags, "--stage-changes");
  assert.equal(stage(mismatch, "schema").status, "fail");
  assert.equal(detail(mismatch, "schema").reason, "previous-changed");
  assert.equal(detail(mismatch, "schema").counts, undefined);
});

test("case fingerprints survive replay flag reorder and reject different criteria", async (t) => {
  const { root, dir } = await setup(t);
  const saved = join(root, "baseline.json");
  cpSync("docs/replay", join(root, "cases"), { recursive: true });
  const a = join(root, "cases/01-save.json"),
    b = join(root, "cases/02-cancel.json");
  const spec = JSON.parse(readFileSync(a, "utf8"));
  spec.steps.at(-1).operations = 2;
  writeFileSync(a, JSON.stringify(spec));
  const before = cli(1, dir, "--replay", a, "--replay", b);
  writeFileSync(saved, JSON.stringify(before));
  const args = [dir, "--baseline", saved, "--replay", b, "--replay", a];
  assert.equal(stage(await verify(args), "comparison").evidence.reason, "scope-mismatch");
  const next = cli(1, ...args, "--stage-changes");
  assert.equal(detail(next, "replay").counts.existing, 0);
  const failure = detail(next, "replay-2");
  assert.equal(failure.caseFingerprint, stage(before, "replay").basis);
  assert.equal(failure.groups[0].step, 3);
  assert.equal(failure.groups[0].code, "expected-operations");
  assert.equal(failure.counts.existing, 1);
  assert.ok(!JSON.stringify(changeSet(next)).includes(root));
  spec.steps.at(-1).operations = 1;
  writeFileSync(a, JSON.stringify(spec));
  const changed = cli(0, ...args, "--stage-changes");
  assert.equal(detail(changed, "replay-2").status, "incomparable");
  assert.equal(detail(changed, "replay-2").counts, undefined);
});

test("doctor codes, mismatched scopes and invalid baselines are never inferred from prose", async (t) => {
  const { root, dir, manifest, pkg } = await setup(t);
  const saved = join(root, "baseline.json");
  const before = await verify([dir]);
  const compare = async (data, ...flags) => {
    writeFileSync(saved, JSON.stringify(data));
    return verify([dir, "--stage-changes", "--baseline", saved, ...flags]);
  };
  await assert.rejects(verify([dir, "--stage-changes"]), /requires --baseline/);
  const mismatch = await compare({ ...before, toolVersion: "0.1.2" });
  assert.equal(changeSet(mismatch).reason, "tool-version-mismatch");
  assert.equal(changeSet(await compare(before, "--strict-surfaces")).status, "incomparable");
  pkg.dsh.client.inject = [];
  writeFileSync(manifest, JSON.stringify(pkg));
  const after = await compare(before);
  assert.equal(after.exitCode, 1);
  assert.equal(detail(after, "doctor").groups[0].code, "missing-inject");
  assert.equal(detail(after, "doctor").counts.added, 1);
  stage(after, "doctor").evidence.issues[0] = "different message";
  assert.equal(detail(await compare(after), "doctor").counts.existing, 1);
  stage(after, "doctor").evidence.diagnostics[0].file = "/private/tmp/project";
  assert.equal((await compare(after)).exitCode, 2);
  writeFileSync(saved, "{");
  const broken = cli(2, dir, "--baseline", saved, "--stage-changes");
  assert.equal(stage(broken, "doctor").status, "fail");
  assert.ok(stage(broken, "comparison").error);
});

test("stage changes report unknown evidence and refuse damaged schema counts", async (t) => {
  const { root, dir, file } = await setup(t);
  const saved = join(root, "baseline.json"),
    prior = join(root, "prior.mjs");
  cpSync(file, prior);
  const args = [dir, "--previous", prior];
  const before = await verify(args);
  writeFileSync(saved, JSON.stringify(before));
  const client = join(dir, "client.mjs");
  const source = readFileSync(client, "utf8");
  writeFileSync(client, source.replace("mount(ctx", "if (enabled) mount(ctx"));
  const partial = await verify([...args, "--baseline", saved, "--stage-changes"]);
  assert.equal(partial.exitCode, 3);
  assert.equal(detail(partial, "doctor").status, "unknown");
  assert.equal(detail(partial, "doctor").counts, undefined);
  writeFileSync(client, source);
  stage(before, "schema").evidence.counts.high = 1;
  writeFileSync(saved, JSON.stringify(before));
  const corrupt = cli(2, ...args, "--baseline", saved, "--stage-changes");
  assert.match(stage(corrupt, "comparison").error, /Invalid stage/);
});

test("a failed sibling cannot turn an unobserved host or slot into a resolved failure", async () => {
  const { stageChanges } = await import("../src/stage-changes.mjs");
  const report = {
    scope: { replay: [], host: ["alpha", "rc"] },
    stages: [
      {
        id: "compat", required: true, status: "fail",
        evidence: {
          analysis: { issues: [] },
          cells: ["alpha", "rc"].map(version => ({ version, status: "failed", reason: "dispose-failed" })),
        },
      },
      {
        id: "connections", required: true, status: "fail",
        evidence: {
          slots: ["one", "two"].map(id => ({
            id, file: "client.js", status: "fail", reason: "duplicate-registration",
          })),
        },
      },
    ],
  };
  const next = structuredClone(report);
  const cell = stage(next, "compat").evidence.cells[1];
  const slot = stage(next, "connections").evidence.slots[1];
  Object.assign(cell, { status: "unverified", reason: "timeout" });
  Object.assign(slot, { status: "unknown", reason: "runtime-unverified" });
  for (const result of [stageChanges(report, next), stageChanges(next, report)]) {
    assert.equal(result.status, "partial");
    for (const row of result.stages) {
      assert.equal(row.status, "unknown");
      assert.equal(row.counts, undefined);
      assert.equal(row.after, "fail");
    }
  }
  Object.assign(cell, { status: "passed", reason: null });
  Object.assign(slot, { status: "pass", reason: null });
  for (const row of stageChanges(report, next).stages)
    assert.deepEqual(row.counts, { existing: 1, added: 0, resolved: 1 });
  stage(next, "compat").status = "pass";
  assert.throws(() => stageChanges(next, report), /Invalid stage/);
});
