import { surfacePreview } from "./surface-preview.mjs";
import { projectPreview } from "./project-preview.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { serve } from "../playground/server.mjs";
import { runWeb } from "./host.mjs";
import { fixture } from "./web-fixture.mjs";

async function sample(scope) {
  await scope.getByRole("heading", { name: "Peak Guard" }).waitFor();
  assert.equal(await scope.locator("tbody tr").count(), 12);
  const result = await scope.locator("tbody td").allTextContents();
  console.log(
    "Table layout",
    await scope.locator(".rates").evaluate((node) => ({
      width: node.clientWidth,
      row: getComputedStyle(node.querySelector("tbody tr")).display,
    })),
  );
  const toggle = scope.getByRole("switch", { name: "호출 보호" });
  await toggle.click();
  await scope.getByRole("button", { name: "적용", exact: true }).click();
  await scope.getByText("저장됨", { exact: true }).waitFor();
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  return result;
}
async function mock(root) {
  const entry = join(root, "example.jsx");
  const example = (n) =>
    "export default function Example({locale}){return <p>Test " + n + " {locale}</p>}";
  writeFileSync(entry, example(1));
  const server = await serve({ port: 0, entry });
  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const external = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await context.route("**/*", (route) => {
      if (route.request().url().startsWith(server.url)) return route.continue();
      external.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    await page.goto(server.url + "#example=peak");
    const preview = page.frameLocator("iframe");
    const click = (name) => page.getByRole("button", { name, exact: true }).click();
    const toggle = preview.getByRole("switch");
    const visible = (t) => preview.getByText(t, { exact: true }).waitFor();
    await visible("MOCK · UTC+9");
    const reference = await sample(preview);
    const axis = preview.getByRole("slider");
    const filter = (name) => preview.getByRole("button", { name, exact: true }).click();
    await filter("피크 종료");
    assert.equal(await preview.locator("tbody tr").count(), 5);
    await preview.locator(".jump").click();
    assert.equal(await axis.inputValue(), "600");
    await filter("피크 시작");
    assert.equal(await preview.locator("tbody tr").count(), 7);
    await filter("전체");
    await filter("현재로");
    assert.deepEqual(await preview.locator("tbody td").allTextContents(), reference);
    await axis.press("ArrowRight");
    assert.equal(await axis.getAttribute("aria-valuetext"), "09:25");
    await preview.getByRole("button", { name: "현재로" }).click();
    assert.equal(await axis.inputValue(), "560");
    await preview.getByRole("button", { name: "DeepSeek", exact: true }).click();
    await preview.locator(".rate-detail").getByText("DeepSeek").waitFor();
    const row = (name) =>
      preview.locator("tbody tr").filter({ hasText: name }).locator("td[data-label]");
    const summary = preview.locator(".rate-summary span");
    const detail = preview.locator(".rate-detail span");
    for (let step = 0; step < 7; step++) await axis.press("ArrowRight");
    assert.equal(await axis.getAttribute("aria-valuetext"), "09:55");
    assert.deepEqual(await row("DeepSeek").allTextContents(), ["일반", "10:00"]);
    assert.deepEqual(await row("Summit Compute").allTextContents(), ["피크", "10:00"]);
    // Two suppliers enter peak as two leave it. The total alone cannot detect a stale row.
    await axis.press("ArrowRight");
    assert.equal(await axis.getAttribute("aria-valuetext"), "10:00");
    assert.deepEqual(await row("DeepSeek").allTextContents(), ["피크", "13:00"]);
    assert.deepEqual(await row("Summit Compute").allTextContents(), ["일반", "13:00"]);
    assert.equal(await detail.first().textContent(), "10:00 · 피크");
    assert.equal(await detail.nth(1).textContent(), "다음 전환 13:00 → 일반");
    assert.equal(await summary.textContent(), "피크 5 · 일반 7");

    await axis.press("End");
    assert.equal(await axis.getAttribute("aria-valuetext"), "23:55");
    assert.deepEqual(await row("Meridian").allTextContents(), ["피크", "24:00"]);
    assert.deepEqual(await row("DeepSeek").allTextContents(), ["일반", "10:00 (+1)"]);
    assert.equal(await summary.textContent(), "피크 1 · 일반 11");
    await axis.press("Home");
    assert.equal(await axis.getAttribute("aria-valuetext"), "00:00");
    assert.equal(await summary.textContent(), "피크 0 · 일반 12");

    const band = preview.locator(".timeline").first();
    await band.click({ position: { x: 12, y: 15 } });
    assert.notEqual(await axis.inputValue(), "560");
    // Allow a pixel of pointer rounding and half a five-minute step.
    const width = (await band.boundingBox()).width;
    const minutes = Number(await axis.inputValue());
    assert.equal(minutes % 5, 0);
    assert.ok(Math.abs(minutes - (12 / width) * 1440) <= 1440 / width + 2.5);
    await click("재실행");
    await preview.getByRole("switch", { checked: true }).waitFor();
    assert.deepEqual(await preview.locator("tbody td").allTextContents(), reference);
    const ruler = page.getByRole("separator", { name: "미리보기 너비" });
    await ruler.press("Home");
    assert.equal(await axis.inputValue(), "560");
    assert.equal(await ruler.getAttribute("aria-valuenow"), "320");
    await ruler.press("Shift+ArrowRight");
    assert.equal(await ruler.getAttribute("aria-valuenow"), "330");
    const handle = await ruler.boundingBox();
    await page.mouse.move(handle.x + 10, handle.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle.x + 45, handle.y + 10);
    await page.mouse.up();
    assert.equal(await ruler.getAttribute("aria-valuenow"), "400");
    await page.getByLabel("너비", { exact: true }).selectOption("360");
    await click("다크 테마");
    await preview.locator("[data-theme=dark]").waitFor();
    assert.equal(await page.locator("iframe").evaluate((el) => el.clientWidth), 360);
    assert.equal(await preview.locator(".timeline").first().isVisible(), false);
    await preview.locator(".map-toggle").click();
    await page.getByLabel("언어").selectOption("de");
    await visible("Tarifvergleich");
    assert.ok(await preview.locator("body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(
      await preview
        .locator(".timeline")
        .first()
        .evaluate((el) => el.clientWidth > 100),
    );
    const other = await context.newPage();
    other.setDefaultTimeout(6000);
    other.on("pageerror", (e) => errors.push(e.message));
    await other.goto(server.url + "#example=breeder");
    await other.locator(".bookmark").waitFor();
    await Promise.all([click("현재 설정 저장"), other.locator(".bookmark").click()]);
    for (const tab of [page, other]) {
      await tab.locator(".saved").nth(1).waitFor();
      assert.equal(await tab.locator(".saved").count(), 2);
    }
    for (const tab of [page, other]) {
      const keys = await tab.evaluate(() =>
        Object.keys(localStorage).filter((key) => key.startsWith("dslyx.playground.v2:")),
      );
      assert.equal(keys.length, 2);
    }
    await other.reload();
    await other.locator(".saved").filter({ hasText: "Peak Guard" }).waitFor();
    await other
      .locator(".saved")
      .filter({ hasText: "Breeder" })
      .getByRole("button", { name: "삭제" })
      .click();
    await page.locator(".saved").filter({ hasText: "Breeder" }).waitFor({ state: "detached" });
    await other.close();
    const selected = page.locator(".saved button[aria-current=true]");
    await selected.filter({ hasText: "Deutsch · 360px · 다크" }).waitFor();
    const link = page.url();
    await click("Breeder");
    await visible("Breeder");
    await page.locator(".saved button").first().click();
    await visible("Tarifvergleich");
    assert.equal(page.url(), link);
    await selected.waitFor();
    await page.reload();
    await visible("Tarifvergleich");
    await page.getByLabel("언어").selectOption("ko");
    const diagnostics = page.getByRole("region", { name: "저장 진단", exact: true });
    await page.getByRole("tab", { name: "미리보기", exact: true }).press("ArrowRight");
    await page.keyboard.press("Enter");
    await diagnostics.locator('[data-kind="snapshot"]').waitFor();
    await click("빈 목록");
    await visible("등록된 항목이 없습니다.");
    await toggle.click();
    await preview.getByRole("button", { name: "적용", exact: true }).click();
    await diagnostics.locator('[data-state="accepted"]').waitFor();
    const filterTrace = diagnostics.getByRole("button", { name: "요청·결과만" });
    await filterTrace.click();
    assert.equal(await diagnostics.locator('[data-kind="editor"]').count(), 0);
    await diagnostics.locator('[data-state="accepted"]').waitFor();
    await filterTrace.click();
    await diagnostics.locator('[data-kind="snapshot"]').first().waitFor();
    await click("읽기 전용");
    await visible("읽기 전용");
    assert.ok(await toggle.isDisabled());
    await diagnostics.locator('[data-state="readonly"]').waitFor();
    assert.equal(await diagnostics.locator('[data-kind="request"]').count(), 0);
    for (const scenario of ["느린 응답", "저장 오류", "저장 충돌"]) {
      await click(scenario);
      await preview.getByRole("switch", { checked: true, disabled: false }).click();
      const apply = () => preview.getByRole("button", { name: "적용", exact: true }).click();
      await apply();
      if (scenario === "느린 응답") {
        await visible("적용 중…");
        await diagnostics.locator('[data-kind="request"]').waitFor();
        assert.equal(await diagnostics.locator('[data-kind="result"]').count(), 0);
      } else {
        await diagnostics.locator('[data-state="refused"]').waitFor();
        await diagnostics.locator(scenario === "저장 충돌" ? '[data-state="conflict"]' : '[data-state="failed"]').waitFor();
      }
      if (scenario === "저장 오류") await preview.getByRole("button", { name: "다시 시도" }).click();
      if (scenario === "저장 충돌") {
        await preview.getByRole("button", { name: "초안 유지" }).click();
        await apply();
      }
      await visible("저장됨");
      await diagnostics.locator('[data-state="accepted"]').waitFor();
    }
    await page.getByRole("tab", { name: "미리보기", exact: true }).click();
    await diagnostics.waitFor({ state: "detached" });
    // Replay the conflict and take the discard path without resetting the editor again.
    await click("재실행");
    await preview.getByRole("switch", { checked: true, disabled: false }).click();
    const actions = preview.locator(".dslyx-actions");
    const applyDraft = actions.getByRole("button", { name: "적용", exact: true });
    await applyDraft.click();
    await actions.getByRole("alert").waitFor();
    await actions.getByRole("button", { name: "초안 유지" }).waitFor();
    assert.equal(await toggle.isChecked(), false);
    assert.equal(await applyDraft.count(), 0);
    await actions.getByRole("button", { name: "취소", exact: true }).click();
    await preview.getByRole("switch", { checked: true, disabled: false }).waitFor();
    assert.equal(await actions.locator("button, [role=alert], [role=status], .dslyx-change").count(), 0);
    await toggle.click();
    await applyDraft.click();
    await actions.getByRole("status").filter({ hasText: /^저장됨$/ }).waitFor();
    assert.equal(await toggle.isChecked(), false);
    await click("Breeder");
    await visible("현재 지침");
    await preview.getByRole("button", { name: "원문 선택" }).click();
    assert.equal(
      await preview
        .locator(".instruction dd")
        .evaluate((el) => getSelection().toString() === el.textContent),
      true,
    );
    assert.equal(await preview.locator("progress").getAttribute("value"), "4");
    for (const id of ["en", "zh", "ko", "ja", "es", "fr", "de", "ru", "pt", "hi"]) {
      await page.getByLabel("언어").selectOption(id);
      await preview.locator(".sample[lang=" + id + "]").waitFor();
    }
    await page.getByLabel("언어").selectOption("ko");
    // Reopen a saved scenario from the compact layout, including the width
    // and theme. A narrow table still needs both labels and both time spans.
    await page.setViewportSize({ width: 320, height: 740 });
    await preview.locator(".sample[lang=ko]").waitFor();
    await page.waitForFunction(() => document.querySelector("iframe").clientWidth === 320);
    const saved = page.locator(".saved button").first();
    await saved.scrollIntoViewIfNeeded();
    // Verify the compact layout after scrolling past the sandboxed frame.
    await saved.hover();
    assert.ok(
      await saved.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        return (
          rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth
        );
      }),
    );
    await saved.click();
    await visible("Tarifvergleich");
    assert.equal(page.url(), link);
    assert.ok(await page.getByRole("slider", { name: "패널 너비" }).isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await preview.locator(".map-toggle").click();
    await preview.locator(".timeline").first().waitFor();
    assert.equal(await preview.locator(".intervals span").count(), 24);
    const labels = await preview
      .locator("tbody tr:first-child [data-label]")
      .evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell, "::before").content));
    assert.equal(labels.length, 2);
    assert.ok(labels.every((label) => label !== "none" && label.length > 2));
    await click("삭제");
    await page.locator(".saved").waitFor({ state: "detached" });
    assert.equal(await page.locator(".saved").count(), 0);
    await page.evaluate(() =>
      localStorage.setItem("dslyx.playground.v1:example.jsx", JSON.stringify([location.hash.slice(1)])),
    );
    await page.reload();
    await selected.filter({ hasText: "Deutsch · 360px · 다크" }).waitFor();
    await click("삭제");
    await page.locator(".saved").waitFor({ state: "detached" });
    await page.reload();
    await visible("Tarifvergleich");
    assert.equal(await page.locator(".saved").count(), 0);
    await page.getByLabel("언어").selectOption("ko");
    await click("example.jsx");
    await visible("Test 1 ko");
    await page.setViewportSize({ width: 390, height: 870 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    writeFileSync(entry, "export default (");
    await page.getByRole("alert").waitFor();
    writeFileSync(entry, example(2));
    await visible("Test 2 ko");
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log("Mock: 6 scenarios, saved state, replay, custom live reload, 0 external requests");
    return reference;
  } finally {
    await browser?.close();
    await server.close();
  }
}
const root = mkdtempSync(join(homedir(), ".dslyx-playground-"));
try {
  const reference = await mock(root);
  await projectPreview(root);
  await surfacePreview(root);
  for (const [i, file] of process.argv.slice(2).entries()) {
    const cli = resolve(file);
    const version = execFileSync(cli, ["--version"], {
      encoding: "utf8",
      cwd: root,
      env: { HOME: root, PATH: process.env.PATH },
    }).trim();
    console.log(
      version,
      await runWeb(cli, join(root, String(i)), {
        prepare: async (dir) => [await fixture(dir, "dslyx-preview", "fixtures/playground/client.js")],
        async run({ page, button }) {
          await button("Account menu").click();
          await page.getByRole("menuitem", { name: /^Settings/ }).click();
          await page.getByText("dslyx comparison", { exact: true }).click();
          await page.getByText("DSH · TEST DATA").waitFor();
          assert.deepEqual(await sample(page.locator(".sample")), reference);
          await button("Breeder").click();
          await page.getByText("현재 지침", { exact: true }).waitFor();
          return { rows: 12, save: true, summary: true };
        },
      }),
    );
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
