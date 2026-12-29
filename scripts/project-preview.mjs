import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { serve } from "../playground/server.mjs";
import { scaffold } from "../src/scaffold.mjs";

export async function projectPreview(root) {
  const entry = join(root, "dsh-live");
  await scaffold("create", entry, "settings", true);
  const definition = join(entry, "dslyx/definition.mjs");
  const source = readFileSync(definition, "utf8");
  const settings = join(entry, "dslyx/settings.mjs");
  writeFileSync(
    settings,
    readFileSync(settings, "utf8").replace(
      "const renderers = {};",
      `
    const renderers = {
      limit({React,Field,item,controlId,editor,store}){
        return React.createElement("div",{"data-real":"limit"},
          React.createElement(Field,{editor,store,target:editor.target(item.id),controlId}));
      }
    };`,
    ),
  );
  writeFileSync(definition, "export const categories = [");
  const server = await serve({ entry, port: 0 });
  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const external = [],
      errors = [];
    await context.route("**/*", (route) => {
      if (route.request().url().startsWith(server.url)) return route.continue();
      external.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.url + "?discard=1#locale=en&draft=discard");
    const issue = page.getByRole("alert");
    await issue.filter({ hasText: "definition.mjs" }).waitFor();
    writeFileSync(definition, source);
    const frame = page.frameLocator("iframe");
    const button = (name) => frame.getByRole("button", { name, exact: true });
    const tab = (name) => frame.getByRole("tab", { name, exact: true }).click();
    const click = (name) => page.getByRole("button", { name, exact: true }).click();
    const field = (name) => frame.getByLabel(name, { exact: true });
    await tab("Advanced");
    await frame.locator("[data-real=limit]").waitFor();
    assert.equal(await field("Limit").inputValue(), "10");
    const changed = source
      .replace(
        '{ id: "note",',
        '{id:"extra",binding:{key:"extra",path:["extra"]},type:"text",label:"settings.extra",default:"seed"},\n      { id: "note",',
      )
      .replace("en: {", 'en: {"settings.extra":"Extra",')
      .replace("ko: {", 'ko: {"settings.extra":"추가",');
    writeFileSync(definition, changed);
    await frame.getByRole("tab", { name: "General", selected: true }).waitFor();
    await tab("Advanced");
    assert.equal(await field("Extra").inputValue(), "seed");
    await field("Extra").fill("private-draft");
    await field("Limit").fill("72");
    await frame.locator("[role=tab][data-changed]").filter({ hasText: "Advanced" }).waitFor();
    assert.equal(await frame.locator(".dslyx-row[data-changed]").count(), 2);
    await page.getByLabel("언어").selectOption("ko");
    await page.getByLabel("너비", { exact: true }).selectOption("320");
    await click("다크 테마");
    await frame.locator("html[style*=dark]").waitFor();
    assert.equal(await field("추가").inputValue(), "private-draft");
    assert.equal(await field("한도").inputValue(), "72");
    assert.equal(await frame.locator("html").evaluate((n) => n.style.colorScheme), "dark");
    assert.equal(await page.locator("iframe").evaluate((n) => n.clientWidth), 320);
    const trace = page.getByRole("region", { name: "저장 진단", exact: true });
    await page.getByRole("tab", { name: "저장 진단" }).click();
    await trace.locator('[data-state="draft"]').waitFor();
    assert.equal(await field("추가").inputValue(), "private-draft");
    await click("현재 설정 저장");
    assert.equal(new URL(page.url()).search, "");
    assert.equal(
      new URL(page.url()).hash,
      "#example=custom&locale=ko&width=320&theme=dark&scenario=normal",
    );
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify(localStorage)),
      /private-draft|discard/,
    );
    writeFileSync(definition, "export const categories = [");
    await issue.filter({ hasText: "definition.mjs" }).waitFor();
    writeFileSync(definition, changed);
    await issue.waitFor({ state: "detached" });
    assert.equal(await field("추가").inputValue(), "private-draft");
    await page.getByLabel("언어").selectOption("en");
    await button("Apply").click();
    await button("Use inherited value · Extra").waitFor();
    assert.equal(await frame.locator("[role=tab][data-changed]").count(), 0);
    await button("Use inherited value · Limit").click();
    await button("Apply").click();
    await button("Use inherited value · Limit").waitFor({ state: "detached" });
    assert.equal(await field("Limit").inputValue(), "10");
    assert.equal(await field("Extra").inputValue(), "private-draft");
    await trace.getByText(/해제 · 대상/).waitFor();
    const download = page.waitForEvent("download");
    await click("JSON 내보내기");
    const text = readFileSync(await (await download).path(), "utf8");
    assert.doesNotMatch(text, /private-draft|limit|extra|stack|path|value/i);
    const rows = JSON.parse(text);
    assert.deepEqual(
      rows.filter((row) => row.kind === "request").map((row) => row.op),
      ["set", "set", "unset"],
    );
    assert.equal(
      rows.filter((row) => row.kind === "result" && row.result === "accepted").length,
      2,
    );
    assert.equal(
      rows.findLast((row) => row.op === "unset").target,
      rows.findLast((row) => row.op === "set").target,
    );
    await click("끄고 지우기");
    await trace.waitFor({ state: "detached" });
    assert.equal(await field("Extra").inputValue(), "private-draft");
    await page.getByRole("tab", { name: "저장 진단" }).click();
    await trace.locator('[data-state="ready"]').waitFor();
    assert.equal(await trace.locator('[data-kind="request"]').count(), 0);
    for (const [scenario, recover] of [
      ["저장 오류", "Retry"],
      ["저장 충돌", "Keep draft on current version"],
    ]) {
      await click(scenario);
      await tab("Advanced");
      assert.equal(await field("Extra").inputValue(), "seed");
      await field("Extra").fill("retry");
      await button("Apply").click();
      await trace.locator('[data-state="refused"]').waitFor();
      await trace
        .locator(scenario === "저장 충돌" ? '[data-state="conflict"]' : '[data-state="failed"]')
        .waitFor();
      await button(recover).click();
      if (scenario === "저장 충돌") await button("Apply").click();
      await button("Use inherited value · Extra").waitFor();
      assert.equal(await field("Extra").inputValue(), "retry");
    }
    await click("끄고 지우기");
    await click("정상");
    const conditional = changed
      .replace('id: "advanced",', 'id: "advanced", when: {key:"enabled"},')
      .replace('id: "mode",', 'id: "mode", when: {key:"enabled"},');
    writeFileSync(definition, conditional);
    const toggle = frame.getByRole("checkbox", { name: "Enabled" });
    await frame.getByRole("tab").first().waitFor({ state: "detached" });
    await toggle.waitFor();
    assert.equal(await field("Mode").count(), 0);
    await toggle.check();
    await field("Mode").waitFor();
    await tab("Advanced");
    await field("Extra").fill("held");
    await tab("General");
    await toggle.uncheck();
    assert.equal(await frame.getByRole("tab").count(), 0);
    assert.equal(await field("Extra").count(), 0);
    await toggle.check();
    await tab("Advanced");
    assert.equal(await field("Extra").inputValue(), "held");
    writeFileSync(definition, changed);
    await frame.getByRole("tab", { name: "General", selected: true }).waitFor();
    await click("읽기 전용");
    await tab("Advanced");
    assert.ok(await field("Extra").isDisabled());
    await click("정상");
    const group = {
      id: "weights",
      restorable: true,
      label: "Weights",
      repeat: { rows: "byId", order: "rowOrder" },
      items: [
        {
          id: "weight",
          restorable: true,
          label: "Weight",
          binding: { key: "weight", path: ["amount"] },
          type: "number",
          min: 1,
          max: 99,
          default: 10,
        },
      ],
    };
    writeFileSync(definition, changed.replace("]);", JSON.stringify(group) + "]);"));
    await tab("Weights");
    await button("Add row").click();
    const cells = frame.getByRole("spinbutton", { name: /^Weight ·/ });
    const firstId = await cells.first().getAttribute("id");
    await cells.first().fill("110");
    await button("Add row").click();
    await cells.nth(1).fill("24");
    const firstLabel = await frame
      .locator("label")
      .filter({ hasText: /^Weight ·/ })
      .first()
      .textContent();
    await frame
      .getByRole("button", { name: /^Move down/ })
      .first()
      .click();
    assert.equal(await cells.nth(1).getAttribute("id"), firstId);
    assert.equal(await cells.nth(1).getAttribute("aria-invalid"), "true");
    await tab("General");
    await button(firstLabel).click();
    assert.ok(await cells.nth(1).evaluate((el) => el === document.activeElement));
    await tab("General");
    const search = frame.getByRole("combobox", { name: "Search" });
    await search.fill(firstLabel);
    await search.press("Enter");
    assert.ok(await cells.nth(1).evaluate((el) => el === document.activeElement));
    await cells.nth(1).fill("42");
    await button("Apply").click();
    await button("Apply").waitFor({ state: "detached" });
    await cells.nth(1).fill("51");
    await frame
      .getByRole("button", { name: /^Move up/ })
      .nth(1)
      .click();
    await button("Apply").click();
    await button("Restore · Weights").waitFor();
    await button("Restore · " + firstLabel).click();
    assert.equal(await cells.first().inputValue(), "42");
    assert.equal(await cells.first().getAttribute("id"), firstId);
    await button("Cancel").click();
    await button("Restore · Weights").click();
    assert.equal(await cells.nth(1).inputValue(), "51");
    await button("Apply").click();
    await button("Apply").waitFor({ state: "detached" });
    await cells.nth(1).fill("42");
    await button("Apply").click();
    await button("Apply").waitFor({ state: "detached" });
    await frame
      .getByRole("button", { name: /^Remove ·/ })
      .first()
      .click();
    await button("Apply").click();
    await button("Apply").waitFor({ state: "detached" });
    assert.equal(await cells.count(), 1);
    assert.equal(await cells.first().inputValue(), "42");
    assert.ok(await frame.locator("body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    console.log("320px stable row focus, validation, search, reorder, save and removal passed");
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(
      "Settings project: live field and renderer, recovery, drafts, save and conflict, 0 external requests",
    );
  } finally {
    await browser?.close();
    await server.close();
  }
}
