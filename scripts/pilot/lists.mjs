import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { scaffold } from "../../src/scaffold.mjs";
import { runWeb } from "../host.mjs";

const root = mkdtempSync(join(homedir(), ".dslyx-lists-"));
const name = "dsh-list-pilot";
const dir = join(root, name);
function replace(file, from, to) {
  const path = join(dir, file);
  const source = readFileSync(path, "utf8");
  assert.ok(source.includes(from));
  writeFileSync(path, source.replace(from, to));
}

// Runs only in the temporary plugin. Project two known parents onto 1.x groups.
function install(ctx, React, name, mount) {
  const raw = (window.listPilot = ctx.configForms.get(name));
  const paths = new Map();
  for (const parent of ["a", "b"]) {
    for (const key of ["rules", "order"]) paths.set(parent + key, ["profiles", parent, key]);
  }
  const project = (layer) =>
    Object.fromEntries(
      [...paths].flatMap(([id, [, parent, key]]) => {
        const value = layer?.profiles?.[parent]?.[key];
        return value === undefined ? [] : [[id, value]];
      }),
    );
  const batches = (window.batches = []);
  const adapter = {
    subscribe: (fn) => raw.subscribe(fn),
    getSnapshot() {
      const view = raw.getSnapshot();
      if (view.status !== "ready") return view;
      return {
        ...view,
        value: project(view.value),
        user: project(view.user),
        base: project(view.base),
      };
    },
    mutate(ops, revision) {
      const view = raw.getSnapshot();
      if (view.revision !== revision || !view.writable) return false;
      const mapped = [];
      for (const {
        path: [id, ...rest],
        ...op
      } of ops) {
        const prefix = paths.get(id);
        if (!prefix || !Object.hasOwn(view.value.profiles, prefix[1])) return false;
        mapped.push({ ...op, path: [...prefix, ...rest] });
      }
      batches.push(mapped.map((op) => op.path));
      return raw.mutate(mapped, revision);
    },
  };
  const context = Object.create(ctx, { configForms: { value: { get: () => adapter } } });
  mount(context, React, name);
}

async function prepare() {
  assert.ok((await scaffold("create", dir, "settings", true)).written);
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "dir");
  replace(
    "index.js",
    "const hostOnly = {};",
    `
const hostOnly = {
  profiles: z.dict(z.object({
    rules: z.dict(z.object({ tag: z.string().default("keep"), limit: z.number().default(10) })).default({}),
    order: z.array(z.string()).default([]),
  })).default({}).volatile(),
};`,
  );
  const categories = ["a", "b"].map((id) => ({
    id,
    label: "pilot." + id,
    repeat: { rows: id + "rules", order: id + "order" },
    items: [
      {
        id: id + "limit",
        label: "pilot.limit",
        type: "number",
        default: 10,
        binding: { key: id + "limit", path: ["limit"] },
      },
    ],
  }));
  writeFileSync(
    join(dir, "dslyx/definition.mjs"),
    `
export const categories = ${JSON.stringify(categories)};
export const messages = {en:{"pilot.a":"Profile A","pilot.b":"Profile B","pilot.limit":"Limit"}};`,
  );
  replace("client.mjs", "mount(ctx, React, name);", `(${install})(ctx, React, name, mount);`);
  execFileSync(process.execPath, ["build.mjs"], { cwd: dir });
}

const snapshot = (page) => page.evaluate(() => window.listPilot.getSnapshot());
const commit = (page, operations, revision) =>
  page.evaluate(([ops, rev]) => window.listPilot.mutate(ops, rev), [operations, revision]);
const set = (path, value) => ({ op: "set", path, value });
const profile = (limit) => ({ rules: { r1: { tag: "keep", limit } }, order: ["r1"] });

async function exercise(page, phase, expected) {
  await page.waitForFunction(() => window.listPilot?.getSnapshot().status === "ready");
  const view = await snapshot(page);
  const initial = { a: profile(11), b: profile(22) };
  if (!phase) {
    assert.deepEqual(view.value.profiles, {});
    const ops = Object.entries(initial).flatMap(([id, data]) => [
      set(["profiles", id], { rules: {}, order: [] }),
      set(["profiles", id, "rules", "r1"], data.rules.r1),
      set(["profiles", id, "order"], ["r1"]),
    ]);
    assert.equal(await commit(page, ops, view.revision), true);
    const saved = await snapshot(page);
    assert.deepEqual(saved.value.profiles, initial);
    assert.equal(saved.revision, view.revision + 1);
    assert.equal(
      await commit(
        page,
        [set(["profiles", "a", "order"], []), set(["profiles", "b", "order"], [])],
        view.revision,
      ),
      false,
    );
    assert.deepEqual(await snapshot(page), saved);
    return;
  }
  assert.deepEqual(view.value.profiles, expected);
  if (phase === 4) {
    assert.deepEqual(view.user.profiles, initial);
    return;
  }
  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Settings/ }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByText(name, { exact: true }).first().click();
  page.setDefaultTimeout(5000);
  const panel = dialog.locator(".dslyx-page");
  const button = (label) => panel.getByRole("button", { name: label, exact: true });
  const cells = panel.locator('input[type="number"]:visible');
  const tab = (id) => panel.getByRole("tab", { name: "Profile " + id.toUpperCase() }).click();
  await cells.first().waitFor({ timeout: 5000 });

  let rev = view.revision;
  let writes = 0;
  async function save(ids) {
    await button("Apply").click();
    await button("Apply").waitFor({ state: "detached", timeout: 5000 });
    const saved = await snapshot(page);
    const batches = await page.evaluate(() => window.batches);
    assert.equal(batches.length, ++writes);
    assert.deepEqual([...new Set(batches.at(-1).map((path) => path[1]))].sort(), ids);
    assert.equal(saved.revision, ++rev);
    for (const { rules, order } of Object.values(saved.value.profiles))
      assert.deepEqual(Object.keys(rules).sort(), [...order].sort());
    assert.deepEqual(saved.value.profiles, expected);
  }
  const search = panel.getByRole("combobox", { name: "Search", exact: true });
  if (phase === 1) {
    for (const id of ["a", "b"]) {
      await tab(id);
      const first = cells.first();
      assert.equal(await first.inputValue(), String(initial[id].rules.r1.limit));
      const beforeCancel = await snapshot(page);
      await button("Remove · r1").click();
      await button("Cancel").click();
      assert.equal(await first.inputValue(), String(initial[id].rules.r1.limit));
      assert.deepEqual(await snapshot(page), beforeCancel);
      await button("Add row").click();
      const key = await panel
        .locator('[data-row-group="' + id + '"]')
        .nth(1)
        .getAttribute("data-row-key");
      await cells.nth(1).fill("42");
      await button("Move down · r1").click();
      await cells.nth(1).and(panel.locator(":focus")).waitFor({ timeout: 3000 });
      expected[id].rules[key] = { tag: "keep", limit: 42 };
      expected[id].order = [key, "r1"];
      await save([id]);
      const other = id === "a" ? "b" : "a";
      await search.fill("Profile " + other + " Limit r1");
      await search.press("Enter");
      const focused = panel.locator('input[type="number"]:focus');
      await focused.waitFor({ timeout: 3000 });
      assert.equal(await focused.inputValue(), String(initial[other].rules.r1.limit));
    }
    return;
  }
  if (phase === 2) {
    for (const id of ["b", "a"]) {
      const key = expected[id].order[0];
      await tab(id);
      await button("Remove · " + key.slice(2, 10)).click();
      delete expected[id].rules[key];
      expected[id].order = ["r1"];
      await save([id]);
    }
    for (const id of ["a", "b"]) {
      await tab(id);
      await button("Use inherited value · Limit · r1").click();
      expected[id].rules.r1.limit = 10;
    }
    await save(["a", "b"]);
    return;
  }
  const inherited = await snapshot(page);
  for (const id of ["a", "b"]) {
    assert.equal(Object.hasOwn(inherited.user.profiles[id].rules.r1, "limit"), false);
    await tab(id);
    assert.equal(await cells.first().inputValue(), "10");
    await cells.first().fill(String(initial[id].rules.r1.limit));
    expected[id] = initial[id];
  }
  await save(["a", "b"]);
}

try {
  await prepare();
  for (const version of ["alpha", "rc"]) {
    const cli = resolve("fixtures/hosts", version, "node_modules/.bin/dsh");
    const expected = { a: profile(11), b: profile(22) };
    for (const phase of [0, 1, 2, 3, 4]) {
      const result = await runWeb(cli, join(root, version), {
        resume: phase > 0,
        prepare: () => (phase ? [] : [dir]),
        run: ({ page }) => exercise(page, phase, expected),
      });
      console.log(version, phase, result.chrome);
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
