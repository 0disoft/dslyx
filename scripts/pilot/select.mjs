import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { runWeb } from "../host.mjs";

const [cli, source] = process.argv.slice(2);
assert.ok(cli && source, "Pass a DSH executable and a CI Diet checkout with dependencies");
const pin = "7a3b57780f75f17e909c0667c81f72fb4d557f30";
const codes = ["auto", "USD", "KRW", "EUR", "CNY", "INR", "JPY"];
const root = mkdtempSync(join(homedir(), ".dslyx-currency-"));
const read = (path) => readFileSync(path, "utf8");

async function prepare(mode) {
  const dir = join(root, mode);
  execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", resolve(source), dir]);
  const run = (command, ...args) => execFileSync(command, args, { cwd: dir, stdio: "inherit" });
  run("git", "checkout", "-q", "--detach", pin);
  cpSync(resolve(source, "node_modules"), join(dir, "node_modules"), {
    recursive: true, verbatimSymlinks: true,
  });
  const entry = join(dir, "src/client/index.ts");
  const bundle = join(dir, "client/index.js");
  if (mode === "shared") {
    const input = read(entry);
    const start = input.indexOf('? React.createElement("select", {', input.indexOf('field.kind === "currency"'));
    const end = input.indexOf(': field.kind === "rules"', start);
    assert.ok(start > 0 && end > start);
    copyFileSync("src/select.d.mts", join(dir, "src/client/select.d.ts"));
    writeFileSync(entry, 'import { renderSelect } from "./select";\n' + input.slice(0, start) + `? renderSelect(React, {
              id: "ci-diet-" + field.key, className: "ci-diet-input", value: String(currencyChoice),
              disabled: disabled || readOnly, "aria-label": label,
              onChange: value => edit(field.key, value),
              options: CURRENCY_CHOICES.map(code => ({
                value: code, label: code === "auto" ? t("currency.auto") + " · " + displayCurrency(locale) : code,
              })),
            })
        ` + input.slice(end));
  }
  run("npm", "run", "build");
  let code = read(bundle);
  if (mode === "shared") {
    // CI Diet ships a fixed CommonJS module table. Supply the tree-shaken export to that table.
    const result = await build({
      stdin: { contents: 'export { renderSelect } from "dslyx/react";', resolveDir: process.cwd() },
      bundle: true, format: "cjs", write: false, minify: true,
    });
    const module = result.outputFiles[0].text;
    assert.doesNotMatch(module, /require\(/);
    const marker = 'var entry = __load("index");';
    assert.equal(code.split(marker).length, 2);
    code = code.replace(marker, () => '__define("select",function(module,exports,require){\n' +
      module + '\n});\n' + marker);
  }
  // Count real calls at the form boundary in both bundles, without replacing the writer.
  const write = "return this.form.mutate(ops, revision);";
  assert.equal(code.split(write).length, 2);
  writeFileSync(bundle, code.replace(write,
    "window.__dietOps.push(structuredClone(ops)); " + write));
  return dir;
}

async function exercise(mode) {
  const dir = await prepare(mode);
  const results = [];
  const saves = [...codes.slice(1), "auto", "reset", null];
  for (const [index, next] of saves.entries()) {
    const prior = index === 0 || saves[index - 1] === "reset" ? "auto" : saves[index - 1];
    const result = await runWeb(resolve(cli), dir + "-profile", {
      resume: index !== 0,
      prepare: () => index === 0 ? [dir] : [],
      observe: (page) => page.addInitScript(() => { window.__dietOps = []; }),
      async run({ page, button }) {
        await button("Account menu").click();
        await page.getByRole("menuitem", { name: /^Settings/ }).click();
        await button("CI Diet").click();
        await page.locator("#ci-diet-tab-billing").click();
        const field = page.getByRole("combobox", { name: "Display currency", exact: true });
        const save = page.locator(".ci-diet-save");
        const discard = page.locator(".ci-diet-discard");
        const reset = page.locator(".ci-diet-row").filter({ has: field }).locator(".ci-diet-reset");
        const writes = () => page.evaluate(() => window.__dietOps);
        assert.equal(await field.inputValue(), prior);
        assert.equal(await field.getAttribute("id"), "ci-diet-displayCurrency");
        assert.equal(await field.getAttribute("data-dslyx-select"), mode === "shared" ? "field" : null);
        const labels = await field.evaluate((el) => Array.from(el.options, (o) => [o.value, o.text]));
        assert.deepEqual(labels, codes.map((v) => [v, v === "auto" ? "Automatic · USD" : v]));
        assert.equal(await reset.count(), index && index < saves.length - 1 ? 1 : 0);
        assert.ok(await save.isDisabled());
        if (next === null) {
          assert.deepEqual(await writes(), []);
          return { prior, labels, writes: [] };
        }
        const change = async () => {
          if (next === "reset") await reset.click();
          else {
            await field.focus();
            await field.selectOption(next);
            assert.equal(await field.inputValue(), next);
            assert.ok(await field.evaluate((el) => el === document.activeElement));
          }
        };
        await change();
        await discard.click();
        assert.equal(await field.inputValue(), prior);
        assert.ok(await save.isDisabled());
        assert.deepEqual(await writes(), []);
        await change();
        await save.click();
        await page.locator(".ci-diet-status[role=status]").filter({ hasText: "Saved" }).waitFor();
        const ops = await writes();
        const op = next === "reset" ? { op: "unset" } : { op: "set", value: next };
        assert.deepEqual(ops, [[{ ...op, path: ["displayCurrency"] }]]);
        assert.equal(await field.inputValue(), next === "reset" ? "auto" : next);
        return { prior, labels, writes: ops };
      },
    });
    results.push(result);
    console.log(mode, prior, next ?? "restart", result.writes.length);
  }
  return results;
}

try {
  const original = await exercise("native");
  const shared = await exercise("shared");
  assert.deepEqual(shared, original);
  console.log("CI Diet currency parity passed", pin, original[0].chrome);
} finally {
  rmSync(root, { recursive: true, force: true });
}
