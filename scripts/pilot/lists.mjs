import { profileForm, groups } from "./profile-form.mjs";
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
function install(ctx, React, name, mount, adapt) {
  const raw = (window.listPilot = ctx.configForms.get(name));
  const adapter = adapt(raw, (window.batches = []));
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
    generation: z.string(),
    rules: z.dict(z.object({ tag: z.string().default("keep"), limit: z.number().default(10) })).default({}),
    order: z.array(z.string()).default([]),
  })).default({}).volatile(),
};`,
  );
  // Only nested profiles are persisted. The UI's flat keys are adapter-local.
  replace("index.js", 'import { categories } from "./dslyx/definition.mjs";', "");
  replace("index.js", 'import { createConfig } from "./dslyx/vendor/schema.mjs";', "");
  replace("index.js", "createConfig(z, categories, hostOnly)", "z.object(hostOnly)");
  writeFileSync(
    join(dir, "dslyx/definition.mjs"),
    `
// @ts-check
/** @satisfies {readonly import("./vendor/contract.mjs").Category[]} */
export const categories = /** @type {const} */ (${JSON.stringify(groups)});
export const messages = {en:{"pilot.a":"Profile A","pilot.b":"Profile B","pilot.alimit":"Profile A Limit","pilot.blimit":"Profile B Limit"}};`,
  );
  replace(
    "client.mjs",
    "mount(ctx, React, name);",
    `(${install})(ctx, React, name, mount, ${profileForm});`,
  );
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "."], {
    cwd: dir,
    stdio: "inherit",
  });
  execFileSync(process.execPath, ["build.mjs"], { cwd: dir });
}

const snapshot = (page) => page.evaluate(() => window.listPilot.getSnapshot());
const commit = (page, operations, revision) =>
  page.evaluate(([ops, rev]) => window.listPilot.mutate(ops, rev), [operations, revision]);
const set = (path, value) => ({ op: "set", path, value });
const profile = (limit) => ({
  generation: crypto.randomUUID(),
  rules: { r1: { tag: "keep", limit } },
  order: ["r1"],
});

async function exercise(page, phase, expected, initial) {
  await page.waitForFunction(() => window.listPilot?.getSnapshot().status === "ready");
  const view = await snapshot(page);
  assert.deepEqual(Object.keys(view.value), ["profiles"]);
  if (!phase) {
    assert.deepEqual(view.value.profiles, {});
    const ops = Object.entries(initial).flatMap(([id, data]) => [
      set(["profiles", id], { generation: data.generation, rules: {}, order: [] }),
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
  if (phase === 5) {
    assert.deepEqual(view.user.profiles, expected);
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
  if (phase === 4) {
    assert.deepEqual(view.user.profiles, initial);
    await cells.first().fill("51");
    await tab("b");
    await cells.first().fill("52");
    assert.equal(await commit(page, [{ op: "unset", path: ["profiles", "a"] }], rev), true);
    rev++;
    const missing = panel.locator("fieldset").filter({ hasText: "Row unavailable" });
    await missing.waitFor();
    assert.match(await missing.innerText(), /Profile A Limit/);
    assert.ok(await missing.getByRole("radio", { name: /Keep draft/ }).isDisabled());
    const sibling = panel.locator("fieldset").filter({ hasText: "Profile B Limit" });
    await sibling.waitFor();
    assert.match(await sibling.innerText(), /Merge candidate/);
    assert.ok(await sibling.getByRole("radio", { name: /Keep draft/ }).isChecked());
    await missing.getByRole("radio", { name: /Use latest/ }).check();
    await button("Confirm selection").click();
    delete expected.a;
    expected.b.rules.r1.limit = 52;
    await save(["b"]);
    return;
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
      await button("Use inherited value · Profile " + id.toUpperCase() + " Limit · r1").click();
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
    expected[id] = structuredClone(initial[id]);
  }
  await save(["a", "b"]);
}

try {
  await prepare();
  for (const version of ["alpha", "rc"]) {
    const cli = resolve("fixtures/hosts", version, "node_modules/.bin/dsh");
    const initial = { a: profile(11), b: profile(22) };
    const expected = structuredClone(initial);
    for (const phase of [0, 1, 2, 3, 4, 5]) {
      const result = await runWeb(cli, join(root, version), {
        resume: phase > 0,
        prepare: () => (phase ? [] : [dir]),
        run: ({ page }) => exercise(page, phase, expected, initial),
      });
      console.log(version, phase, result.chrome);
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
