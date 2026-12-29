// Stage 1 feasibility check. Only synthetic data in disposable checkouts and profiles.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { callbackForm, createEditor } from "dslyx/settings";
import { scaffold } from "../../src/scaffold.mjs";
import { runWeb } from "../host.mjs";

const parent = resolve(process.argv[2] ?? "..");
const root = mkdtempSync(join(homedir(), ".dslyx-scope-"));
const run = (cwd, cmd, ...args) =>
  execFileSync(cmd, args, { cwd, timeout: 120000, encoding: "utf8" }).trim();
function clone(name, pin) {
  const dir = join(root, name);
  run(root, "git", "clone", "--quiet", "--shared", "--no-checkout", join(parent, name), dir);
  run(dir, "git", "checkout", "-q", "--detach", pin);
  cpSync(join(parent, name, "node_modules"), join(dir, "node_modules"),
    { recursive: true, verbatimSymlinks: true });
  assert.equal(run(dir, "git", "rev-parse", "HEAD"), pin);
  return dir;
}

const parents = ["a", "b"];
// V1 fixed bindings take arbitrary literal path segments. No array position in the identity.
function field(path, value) {
  const key = JSON.stringify(path);
  return {
    id: "f" + Buffer.from(key).toString("hex"), binding: { key, path },
    type: typeof value === "number" ? "number" : "text", default: value,
  };
}
function project(group, collection, leaf, values) {
  const fields = parents.map((p, i) => field([group, p, collection, "r1", leaf], values[i]));
  const value = { [group]: Object.fromEntries(parents.map((p, i) =>
    [p, { [collection]: { r1: { [leaf]: values[i] } } }])) };
  return { fields, value };
}

async function exercise(group, collection, leaf, read, write, replacements) {
  const initial = read();
  let writes = 0;
  const { fields } = project(group, collection, leaf, initial);
  assert.equal(new Set(fields.map(f => f.binding.key)).size, 2);
  assert.equal(new Set(fields.map(f => f.id)).size, 2);
  for (const index of [0, 1, 1, 0]) {
    const before = read();
    const next = writes < 2 ? replacements[index] : initial[index];
    const { fields, value } = project(group, collection, leaf, before);
    const view = { status: "ready", revision: writes, writable: true, user: value, value, base: {} };
    const form = callbackForm("pilot", view, ({ operations, revision }) => {
      assert.equal(revision, writes);
      const path = [group, parents[index], collection, "r1", leaf];
      assert.deepEqual(operations, [{ op: "set", target: { namespace: "pilot", key: JSON.stringify(path) },
        path, value: next }]);
      const [op] = operations;
      write(op.path[1], op.path[3], op.value);
      const after = read();
      assert.deepEqual(after, before.with(index, next));
      const saved = project(group, collection, leaf, after).value;
      return { outcome: "applied", snapshot: { ...view, revision: ++writes, value: saved, user: saved } };
    });
    const editor = createEditor({ form, fields });
    try {
      for (const target of [{ namespace: "pilot", key: leaf, row: "r1" },
        { namespace: "other", key: fields[index].binding.key }])
        assert.throws(() => editor.set(target, next), /Unknown target|namespace/);
      assert.equal(editor.getSnapshot().changes.length, 0);
      editor.set(editor.target(fields[index].id), next);
      assert.equal(await editor.save(), "applied");
      assert.equal(editor.read(editor.target(fields[index].id)), next);
    } finally {
      editor.dispose();
    }
  }
  assert.equal(writes, 4);
  assert.deepEqual(read(), initial);
  console.log(group, "two edits and two restorations, no sibling writes");
}

async function plugins() {
  const nk = clone("dsh-natural-korean", "35cbfaf05165e74d37558f9c622bac479fcb3000");
  run(nk, process.execPath, "node_modules/typescript/bin/tsc");
  const { parseConfig } = await import(pathToFileURL(join(nk, "dist/v1/schema.js")));
  const file = join(root, "profile.json");
  const original = parseConfig({ schemaVersion: 1, profiles: Object.fromEntries(parents.map(p =>
    [p, { instructions: [{ id: "other", text: "keep" }, { id: "r1", text: p }] }])) });
  writeFileSync(file, JSON.stringify(original));
  const load = () => parseConfig(readFileSync(file, "utf8"));
  function find(doc, p, key) {
    const items = doc.profiles[p].instructions.filter(item => item.id === key);
    assert.equal(items.length, 1);
    return items[0];
  }
  await exercise("profiles", "instructions", "text", () => {
    const doc = load();
    return parents.map(p => find(doc, p, "r1").text);
  }, (p, key, value) => {
    const doc = load();
    find(doc, p, key).text = value;
    writeFileSync(file, JSON.stringify(parseConfig(doc)));
  }, ["first", "second"]);
  assert.deepEqual(load(), original);

  const cc = clone("dsh-chatgpt-connect", "e4f2524335c072d30f4cb9f09b4dc8fe3d3422f3");
  const { preferences } = await import(pathToFileURL(join(cc, "src/plugin/preferences.ts")));
  function use(fn) {
    const store = preferences(join(root, "synthetic-account"));
    try { return fn(store); } finally { store.close(); }
  }
  use(store => {
    store.configure("a", "r1", { context: 8192, effort: "low" });
    store.configure("b", "r1", { context: 16384, effort: "high" });
  });
  const set = (p, key, context) => use(store => {
    const prior = store.options(p).get(key);
    assert.ok(prior);
    store.configure(p, key, { ...prior, context });
  });
  await exercise("accounts", "models", "context", () => use(store => parents.map(p => {
    const opts = store.options(p).get("r1");
    assert.equal(opts.effort, p === "a" ? "low" : "high");
    return opts.context;
  })), set, [32768, 65536]);
}

async function host() {
  const name = "dsh-scope-pilot";
  const dir = join(root, name);
  assert.ok((await scaffold("create", dir, "settings", true)).written);
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "dir");
  const { fields } = project("profiles", "rules", "limit", [10, 20]);
  const definition = join(dir, "dslyx/definition.mjs");
  for (const scoped of [false, true]) {
    // Compare identical storage paths and UI. The reference uses hand-assigned unique keys.
    const items = fields.map(({ binding, ...f }, i) => ({
      ...f, id: scoped ? f.id : "field" + i, label: "pilot." + i,
      binding: { ...binding, key: scoped ? binding.key : "key" + i },
    }));
    const categories = [{ id: "general", label: "common.general", items }];
    writeFileSync(definition, [
      "// @ts-check",
      '/** @satisfies {readonly import("./vendor/contract.mjs").Category[]} */',
      'export const categories = /** @type {const} */ (' + JSON.stringify(categories) + ');',
      'export const messages = {en: {"pilot.0": "Profile A", "pilot.1": "Profile B"}};',
    ].join("\n"));
    run(dir, process.execPath, "node_modules/typescript/bin/tsc", "-p", ".");
    const timings = [];
    for (let i = 0; i < 6; i++) {
      const start = performance.now();
      run(dir, process.execPath, "build.mjs");
      if (i) timings.push(performance.now() - start);
    }
    console.log(scoped ? "path" : "manual", {
      medianBuildMs: Math.round(timings.sort((a, b) => a - b)[2]),
      definitionBytes: readFileSync(definition).length,
      gzipBytes: gzipSync(readFileSync(join(dir, "lib/client.js")), { level: 9 }).length,
    });
  }
  for (const version of ["alpha", "rc"]) {
    const cli = resolve("fixtures/hosts", version, "node_modules/.bin/dsh");
    const home = join(root, version);
    for (const phase of [0, 1, 2]) {
      const result = await runWeb(cli, home, {
        resume: phase > 0,
        prepare: () => phase ? [] : [dir],
        async run({ page, button }) {
          await button("Account menu").click();
          await page.getByRole("menuitem", { name: /^Settings/ }).click();
          const dialog = page.getByRole("dialog", { name: "Settings" });
          await dialog.getByText(name, { exact: true }).first().click();
          const panel = dialog.locator(".dslyx-page");
          const a = panel.getByLabel("Profile A", { exact: true });
          const b = panel.getByLabel("Profile B", { exact: true });
          assert.equal(await a.inputValue(), phase === 1 ? "31" : "10");
          assert.equal(await b.inputValue(), "20");
          const reset = panel.locator(".dslyx-field > button");
          assert.equal(await reset.count(), phase === 1 ? 1 : 0);
          if (phase === 2) return;
          if (!phase) await a.fill("31");
          else await reset.click();
          await button("Apply").click();
          await button("Apply").waitFor({ state: "detached" });
          assert.equal(await b.inputValue(), "20");
        },
      });
      console.log(version, phase, result.chrome, "OK");
    }
  }
}

try {
  await plugins();
  await host();
} finally {
  rmSync(root, { recursive: true, force: true });
}
