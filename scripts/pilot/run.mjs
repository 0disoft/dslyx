import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runWeb } from "../host.mjs";
import { install, labels } from "./variants.mjs";

const pin = "35cbfaf05165e74d37558f9c622bac479fcb3000";
const [cli, source] = process.argv.slice(2);
assert.ok(cli && source, "Expected DSH executable and Natural Korean repository");
const root = mkdtempSync(join(tmpdir(), "dslyx13-"));
const sample = "짧은 문장으로 써 주세요.";
async function exercise(dir, home, phase, previous) {
  const max = phase === 1 ? 6 : 8;
  return runWeb(resolve(cli), home, {
    resume: phase !== 1,
    prepare: () => (phase === 1 ? [dir] : []),
    async run({ page, button }) {
      await button("Account menu").click();
      await page.getByRole("menuitem", { name: /^Settings/ }).click();
      await button("Natural Korean").click();
      const panel = page.locator('[role="dialog"] [data-nk-panel]');
      const language = panel.locator("select[data-nk-language]");
      await language.selectOption("en");
      const personal = panel.getByRole("textbox", {
        name: "Personal instructions (optional)",
        exact: true,
      });
      const rows = panel.getByLabel(labels.en, { exact: true });
      const document = async () => JSON.parse(await panel.locator("textarea[rows='14']").inputValue());
      await personal.waitFor();
      if (phase === 1) {
        assert.equal(await rows.count(), 0);
        assert.equal(await personal.getAttribute("rows"), "2");
        await panel.getByLabel("Total instruction budget", { exact: true }).fill("1024");
        await personal.fill(sample);
        assert.equal(await rows.inputValue(), "2");
      } else {
        const saved = await document();
        assert.deepEqual(saved, previous);
        assert.equal(saved.revision, phase - 1);
        assert.equal(saved.personalRows, phase === 2 ? 6 : 8);
        assert.equal(await personal.inputValue(), sample);
        assert.equal(await rows.inputValue(), String(saved.personalRows));
        assert.equal(await personal.getAttribute("rows"), String(saved.personalRows));
        if (phase === 3) return { saved };
      }
      assert.equal(await rows.getAttribute("max"), String(max));
      assert.equal(await rows.getAttribute("min"), "2");
      assert.equal(await rows.getAttribute("step"), "1");

      const apply = button("Apply settings");
      await rows.fill("3");
      await panel.locator(".nk-buttons .nk-btn-primary:enabled").waitFor();
      for (const invalid of ["1", "3.5", String(max + 1)]) {
        await rows.fill(invalid);
        await panel.locator("[data-nk-issue]").waitFor();
        assert.ok(await apply.isDisabled());
        await rows.fill("2");
        await panel.locator(".nk-buttons .nk-btn-primary:enabled").waitFor();
        assert.equal(await panel.locator("[data-nk-issue]").count(), 0);
      }
      await rows.fill(String(max));
      await personal.fill("");
      assert.equal(await rows.count(), 0);
      await personal.fill(sample);
      const draft = await document();
      assert.equal(draft.personalRows, max);
      assert.equal(draft.instructions[0].text, sample);
      for (const code of ["ko", "zh", "hi", "es", "fr", "en"]) {
        await language.selectOption(code);
        assert.equal(await panel.getByLabel(labels[code], { exact: true }).inputValue(), String(max));
        assert.deepEqual(await document(), draft);
      }
      if (await panel.locator("[data-nk-issue]").count())
        throw Error(await panel.locator("[data-nk-issue]").innerText());
      await apply.click();
      await panel.getByText("Settings saved.", { exact: true }).waitFor();
      const saved = await document();
      assert.equal(saved.revision, phase);
      assert.equal(saved.budget.maxTokens, 1024);
      assert.equal(saved.personalRows, max);
      assert.equal(saved.instructions[0].text, sample);
      return { saved };
    },
  });
}
async function measure(name) {
  const dir = join(root, name);
  const home = dir + "-home";
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: dir, encoding: "utf8" });
  execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", resolve(source), dir]);
  run("git", "checkout", "--quiet", "--detach", pin);
  run("npm", "ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund");
  const files = () =>
    run("git", "ls-files", "-mo", "--exclude-standard").trim().split("\n").filter(Boolean);
  assert.deepEqual(files(), []);
  function build(maximum) {
    const start = performance.now();
    run("npm", "run", "build");
    const ms = Math.round(performance.now() - start);
    const schema = JSON.parse(readFileSync(join(dir, "dist/schema.json"), "utf8"));
    assert.deepEqual(
      schema.properties.personalRows,
      maximum ? { type: "integer", minimum: 2, maximum } : undefined,
    );
    return { ms, bytes: statSync(join(dir, "dist/client.js")).size };
  }
  const original = build();
  const start = performance.now();
  const expand = await install(dir, name === "shared");
  const setupMs = +(performance.now() - start).toFixed(2);
  const added = files();
  const before = added.map((f) => readFileSync(join(dir, f), "utf8"));
  const initial = build(6);
  console.log(name, { original, added, setupMs, initial });
  const first = await exercise(dir, home, 1);
  const change = performance.now();
  expand();
  const editMs = +(performance.now() - change).toFixed(2);
  const changed = added.filter((f, i) => before[i] !== readFileSync(join(dir, f), "utf8"));
  assert.equal(changed.length, 1);
  const updated = build(8);
  console.log(name, { changed, editMs, updated });
  const second = await exercise(dir, home, 2, first.saved);
  const restart = await exercise(dir, home, 3, second.saved);
  assert.deepEqual(second.saved, { ...first.saved, revision: 2, personalRows: 8 });
  console.log(name, restart.chrome, restart.saved);
  return [first.saved, second.saved];
}
try {
  const native = await measure("native");
  assert.deepEqual(await measure("shared"), native);
  console.log("Matching documents after both saves and restart");
} finally {
  rmSync(root, { recursive: true, force: true });
}
