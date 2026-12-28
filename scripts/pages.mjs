import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { runWeb } from "./host.mjs";
import { fixture } from "./web-fixture.mjs";
import { definePages } from "dslyx/pages";
import pages from "../fixtures/pages/dslyx.pages.json" with { type: "json" };

definePages(pages);
const scenario = {
  async prepare(dir) {
    return [await fixture(dir, "dslyx-pages", "fixtures/pages/client.js")];
  },
  async run({ page, button }) {
    await button("Account menu").click();
    await page.getByText("Settings", { exact: true }).first().click();
    const go = (label) => page.getByText(label, { exact: true }).first().click();
    await go("Blindspot");
    const panel = page.locator(".dslyx-page");
    await panel.getByText("v0.1.0").waitFor();
    await panel.evaluate((el) => (el.style.width = "320px"));
    const fits = () =>
      panel.evaluate(
        (el) => el.getBoundingClientRect().width <= 320 && el.scrollWidth <= el.clientWidth + 1,
      );
    assert.ok(await fits());
    const tabs = panel.getByRole("tab");
    const selected = () => panel.getByRole("tab", { selected: true }).innerText();
    const search = panel.locator("input[role=combobox]");
    const options = panel.getByRole("listbox").getByRole("option");
    const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
    const change = (locale) =>
      page.evaluate(
        (detail) => window.dispatchEvent(new CustomEvent("fixture-language", { detail })),
        locale,
      );
    assert.equal(await tabs.count(), 2);
    await tabs.first().press("ArrowLeft");
    assert.equal(await selected(), "Advanced");
    await tabs.last().press("Home");
    assert.equal(await selected(), "Rules");
    await tabs.first().press("End");
    await change("ko");
    await panel.getByRole("tab", { name: "고급", selected: true }).waitFor();
    assert.ok(await focused(tabs.last()));
    assert.ok(await fits());
    const target = panel.getByLabel("로컬 저장 실패");
    await target.uncheck();
    await target.focus();
    await change("en");
    await panel.getByLabel("Local storage failures").waitFor();
    assert.ok(await focused(panel.getByLabel("Local storage failures")));
    await search.fill("debug");
    await panel.getByRole("status").waitFor();
    assert.equal(await options.count(), 0);
    await search.press("Escape");
    assert.equal(await search.inputValue(), "");
    await search.fill("rules");
    assert.equal(await options.count(), 3);
    await search.press("ArrowDown");
    await search.press("ArrowDown");
    assert.equal(
      await search.getAttribute("aria-activedescendant"),
      await options.nth(1).getAttribute("id"),
    );
    await search.press("Enter");
    const transaction = panel.getByLabel("Database transactions");
    await transaction.waitFor();
    assert.ok(await focused(transaction));
    await search.fill("missing rows");
    await options.first().click();
    assert.ok(await focused(panel.getByLabel("Incomplete query results")));
    await search.fill("persist");
    await search.press("ArrowUp");
    await change("ko");
    await options.filter({ hasText: /로컬 저장 실패/ }).waitFor();
    assert.ok(await focused(search));
    await search.press("Enter");
    await target.waitFor();
    assert.ok(await focused(target));
    assert.equal(await target.isChecked(), false);
    await panel.getByRole("button", { name: "초기화" }).click();
    assert.ok(await target.isChecked());
    await panel.getByRole("combobox", { name: "언어" }).selectOption("en");
    await panel.getByRole("tab", { name: "Advanced", selected: true }).waitFor();
    assert.ok(await fits());
    await go("CI Diet");
    await panel.getByLabel("Show run summary").waitFor();
    assert.equal(await tabs.count(), 0);
    await search.fill("summary-control");
    assert.equal(await options.count(), 1);
    await search.press("Enter");
    assert.ok(await focused(panel.getByLabel("Include timings", { exact: true })));
    const ids = await panel.locator("[id]").evaluateAll((nodes) => nodes.map((node) => node.id));
    assert.equal(new Set(ids).size, ids.length);
    await go("CI Diet Review");
    await panel.getByText("2m 14s").waitFor();
    assert.equal(await tabs.count(), 0);
    return { pages: 3, keyboard: true, focus: true };
  },
};

const hosts = process.argv.slice(2);
assert.ok(hosts.length, "Pass one or more DSH executables");
const root = mkdtempSync(join(homedir(), ".dslyx-pages-"));
try {
  for (const [index, path] of hosts.entries()) {
    const cli = resolve(path);
    const version = execFileSync(cli, ["--version"], {
      encoding: "utf8",
      cwd: root,
      env: { HOME: root, PATH: process.env.PATH },
    }).trim();
    console.log(version, await runWeb(cli, join(root, String(index)), scenario));
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
