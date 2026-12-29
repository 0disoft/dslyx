import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import playwright from "playwright-core/package.json" with { type: "json" };
import { chromium, firefox } from "playwright-core";
import { checkBrowserLayout } from "./visual/options.mjs";
import { serve } from "../playground/server.mjs";
import { encode, examples, scenarios } from "../playground/state.mjs";

const engines = { chromium, firefox };
const selected = process.argv.slice(2);
const assets = ["/preview", "/preview.js", "/preview.css"];
const output = "artifacts/visual";
const errorKind = (error) =>
  ["AssertionError", "TimeoutError", "TypeError", "SyntaxError", "ReferenceError"].includes(error.name)
    ? error.name : "Error";

async function exercise(browser, url, state) {
  const result = { state, stage: "open", requests: [], errors: [], ok: false };
  const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, serviceWorkers: "block" });
  let page;
  try {
    page = await context.newPage();
    page.setDefaultTimeout(8000);
    // Keep only known asset names and error categories, never URLs, messages or page text.
    await context.route("**/*", (route) => {
      if (route.request().url().startsWith(url)) return route.continue();
      result.errors.push("external-request");
      return route.abort();
    });
    page.on("pageerror", (error) => result.errors.push(errorKind(error)));
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      if (assets.includes(path)) result.requests.push({ path, status: response.status() });
    });
    page.on("requestfailed", (request) => {
      const path = new URL(request.url()).pathname;
      if (assets.includes(path)) result.requests.push({ path, status: "failed" });
    });
    await page.goto(url + "#" + encode(state), { waitUntil: "domcontentloaded" });
    const iframe = page.locator("#preview-panel");
    const frame = page.frameLocator("#preview-panel");
    const panel = frame.locator('.sample[lang="ko"][data-theme="' + state.theme + '"]');
    const toggle = panel.getByRole("switch");
    const button = (name) => page.getByRole("button", { name, exact: true });
    assert.equal(await iframe.getAttribute("sandbox"), "allow-scripts");
    async function checkPanel(width) {
      await panel.getByRole("heading", { name: examples[state.example], exact: true }).waitFor();
      assert.equal(await panel.evaluate(() => window.innerWidth), width);
      const data = panel.locator(state.example === "peak" ? "tbody tr" : "dl dd");
      assert.equal(await data.count(), state.example === "peak" ? 12 : 3);
      await data.first().waitFor();
      await panel.getByRole("switch", { checked: true, disabled: false }).waitFor();
      assert.equal(await panel.evaluate(() => Array.from(document.styleSheets)
        .some((sheet) => sheet.href?.endsWith("/preview.css") && !sheet.disabled)), true);
    }
    result.stage = "render-661";
    await checkPanel(661);
    for (const path of assets)
      assert.ok(result.requests.some((r) => r.path === path && r.status === 200));
    assert.equal(await button(scenarios[state.scenario]).getAttribute("aria-pressed"), "true");
    result.stage = "resize-360";
    await page.getByLabel("너비", { exact: true }).selectOption("360");
    await page.waitForFunction(() => document.querySelector("#preview-panel").clientWidth === 360);
    await checkPanel(360);
    result.stage = "edit";
    await toggle.click();
    await panel.getByRole("button", { name: "적용", exact: true }).click();
    if (state.scenario === "slow") {
      result.stage = "pending";
      await panel.getByText("적용 중…", { exact: true }).waitFor();
      assert.ok(await toggle.isDisabled());
    }
    result.stage = "save";
    await panel.getByText("저장됨", { exact: true }).waitFor();
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    result.stage = "scenario-switch";
    const next = button(scenarios[state.scenario === "normal" ? "slow" : "normal"]);
    await next.click();
    await checkPanel(360);
    assert.equal(await next.getAttribute("aria-pressed"), "true");
    assert.equal(await panel.getByText("저장됨", { exact: true }).count(), 0);
    assert.ok(result.requests.every((r) => r.status === 200));
    assert.deepEqual(result.errors, []);
    result.ok = true;
  } catch (error) {
    result.errors.push(errorKind(error));
    if (await page?.frameLocator("#preview-panel").locator('[role="alert"]')
      .count().catch(() => 0)) result.errors.push("frame-alert");
  } finally {
    await context.close();
  }
  return result;
}

for (const name of selected) assert.ok(Object.hasOwn(engines, name), "Expected chromium or firefox");
await mkdir(output, { recursive: true });
const server = await serve({ port: 0 });
try {
  for (const name of selected.length ? selected : Object.keys(engines)) {
    const report = { engine: name, playwright: playwright.version, cases: [] };
    let browser;
    try {
      browser = await engines[name].launch(name === "chromium" ? { channel: "chromium" } : {});
      report.version = browser.version();
      for (const example of ["peak", "breeder"])
        for (const theme of ["light", "dark"])
          for (const scenario of ["normal", "slow"]) {
            const state = { example, locale: "ko", width: 661, theme, scenario };
            const result = await exercise(browser, server.url, state);
            report.cases.push(result);
            if (!result.ok) console.error(JSON.stringify(result));
          }
      await checkBrowserLayout(browser, server.url);
      report.controlLayout = true;
    } catch (error) {
      report.error = errorKind(error);
      console.error(name, "could not complete. Check browser installation and the control layout fixture.");
    } finally {
      await writeFile(output + "/preview-" + name + ".json", JSON.stringify(report, null, 2) + "\n");
      await browser?.close();
    }
    const passed = report.cases.filter((c) => c.ok).length;
    console.log(name, report.version, passed + "/8 previews, control layout", report.controlLayout ? "passed" : "failed");
    if (passed !== 8 || report.error) process.exitCode = 1;
  }
} finally {
  await server.close();
}
