import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import { runWeb } from "./host.mjs";
import { fixture } from "./web-fixture.mjs";

function scenario(cli) {
  return {
    async prepare(dir) {
      const dest = await fixture(dir, "dslyx-editor", "fixtures/editor/client.js");
      const pkg = createRequire(realpathSync(cli)).resolve("@deepseek-ai/schemastery");
      mkdirSync(join(dest, "node_modules/@deepseek-ai"), { recursive: true });
      symlinkSync(dirname(dirname(pkg)), join(dest, "node_modules/@deepseek-ai/schemastery"), "dir");
      copyFileSync("fixtures/editor/index.js", join(dest, "index.js"));
      return [dest];
    },
    async run({ page, button }) {
      await button("Account menu").click();
      await page.getByText("Settings", { exact: true }).first().click();
      const open = async () => {
        await page.getByText("Writing preferences", { exact: true }).first().click();
        await page.locator(".dslyx-page").waitFor();
      };
      await open();
      const panel = page.locator(".dslyx-page");
      const label = (name) => panel.getByLabel(name, { exact: true });
      const check = async (locator, value) => assert.equal(await locator.inputValue(), value);
      const accepted = page.getByTestId("accepted");
      const hostValue = async (text) =>
        accepted.filter({ hasText: text }).waitFor({ state: "attached" });
      await hostValue("Original");
      await label("Live preview").click();
      await panel.getByRole("alert").filter({ hasText: "Save failed" }).waitFor();
      assert.equal(await label("Live preview").getAttribute("aria-pressed"), "true");
      await button("Retry").click();
      await page.getByTestId("callback").filter({ hasText: "1 / 2" }).waitFor({ state: "attached" });
      await label("Budget").fill("950");
      await button("Apply").click();
      await button("Retry").waitFor();
      await panel.getByRole("alert").waitFor();
      await check(label("Budget"), "950");
      assert.equal(JSON.parse(await accepted.textContent()).budget, 280);
      await label("Budget").fill("360");
      await button("Apply").click();
      await hostValue('"budget":360');
      const note = label("Instruction");
      await note.fill("My draft");
      await label("Use instructions").uncheck();
      await note.waitFor({ state: "detached" });
      await label("Use instructions").check();
      await check(note, "My draft");
      await label("Tone").selectOption("formal");
      await label("Budget").fill("20");
      assert.ok(await button("Apply").isDisabled());
      assert.equal(await label("Budget").getAttribute("aria-invalid"), "true");
      await panel.locator(".dslyx-change").getByRole("button", { name: "Budget" }).click();
      assert.ok(await label("Budget").evaluate((el) => document.activeElement === el));
      await label("Budget").fill("420");
      await page.getByTestId("external").evaluate((button) => button.click());
      await hostValue("Other editor");
      await panel.getByText(/Settings changed elsewhere/).waitFor();
      await check(note, "My draft");
      await button("Keep draft on current version").click();
      await button("Apply").click();
      await hostValue("My draft");
      await button("Apply").waitFor({ state: "detached" });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByText("Get started", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await button("Account menu").click();
      await page.getByText("Settings", { exact: true }).first().click();
      await open();
      await hostValue("My draft");
      await check(note, "My draft");
      await check(label("Tone"), "formal");
      await check(label("Budget"), "420");
      await button("Use inherited value · Instruction").click();
      await check(note, "Original");
      await button("Apply").click();
      await hostValue("Original");
      await button("Use inherited value · Instruction").waitFor({ state: "detached" });
      await panel.evaluate((el) => (el.style.width = "320px"));
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      assert.equal(JSON.parse(await accepted.textContent()).budget, 420);
      return { refusal: true, callback: true, conflict: true, reload: true, inherit: true };
    },
  };
}
const hosts = process.argv.slice(2);
assert.ok(hosts.length, "Pass one or more DSH executables");
const root = mkdtempSync(join(homedir(), ".dslyx-editor-"));
try {
  for (const [index, path] of hosts.entries()) {
    const cli = resolve(path);
    const version = execFileSync(cli, ["--version"], {
      encoding: "utf8",
      cwd: root,
      env: { HOME: root, PATH: process.env.PATH },
    }).trim();
    console.log(version, await runWeb(cli, join(root, String(index)), scenario(cli)));
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
