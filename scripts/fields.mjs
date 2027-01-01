import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { scaffold } from "../src/scaffold.mjs";
import { serve } from "../playground/server.mjs";
import { schemaDiff } from "../src/schema-diff.mjs";
import { definition } from "../src/replay-case.mjs";
import { replay } from "../src/replay.mjs";

const tmp = mkdtempSync(join(tmpdir(), "dslyx-fields-")),
  entry = join(tmp, "dsh-fields");
const file = join(entry, "dslyx/definition.mjs");
const out = "artifacts/ui/stage9";
mkdirSync(out, { recursive: true });
let server, browser;
try {
  await scaffold("create", entry, "settings", true);
  const original = readFileSync(file, "utf8");
  server = await serve({ entry, fields: true, port: 0 });
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1100, height: 830 } });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => console.error(e));
  await page.goto(server.url);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const input = (name) => page.getByLabel(name, { exact: true });
  await page.getByText("변경 없음 · 0 B").waitFor();
  const inlineNote = input("advanced note 초안 기본값");
  await inlineNote.fill("before");
  await button("변경만").click();
  await inlineNote.fill("");
  assert.ok(await inlineNote.evaluate(el => el === document.activeElement));
  await inlineNote.pressSequentially("after");
  assert.equal(await inlineNote.inputValue(), "after");
  await inlineNote.fill("");
  await input("필드 검색").focus();
  assert.equal(await inlineNote.count(), 0);
  await button("변경만").click();
  const inlineLimit = input("advanced limit 초안 기본값");
  await inlineLimit.fill("26");
  await input("general mode 초안 기본값").selectOption({ label: "manual" });
  await button("변경만").click();
  assert.equal(await page.locator(".row").count(), 2);
  await button("limit 속성 편집").click();
  assert.equal(await input("기본값").inputValue(), "26");
  await button("목록으로").click();
  assert.ok(await button("limit 속성 편집").evaluate(el => el === document.activeElement));
  await input("기본값").fill("31");
  assert.equal(await inlineLimit.inputValue(), "31");
  await button("이 필드 복원").click();
  assert.equal(await page.locator(".row").count(), 1);
  await button("변경 취소").click();
  await page.getByText("변경 없음 · 0 B").waitFor();
  assert.equal(await inlineLimit.inputValue(), "10");
  assert.equal(await page.locator(".row").count(), 4);
  assert.match(await page.locator(".matrix tbody th").first().innerText(), /켜짐/);
  await page.screenshot({ path: out + "/matrix.png", fullPage: true });
  await input("필드 검색").fill("mode");
  await page.locator(".row").click();
  await button("선택지 2 위로").click();
  await page
    .locator(".comparison")
    .getByText(/순서가 바뀝니다/)
    .waitFor();
  assert.equal(await input("선택값 1").inputValue(), "manual");
  await button("선택지 2 삭제").click();
  await page
    .getByRole("alert")
    .filter({ hasText: /새 기본값/ })
    .waitFor();
  assert.ok(await button("패치 다운로드").isDisabled());
  assert.ok(await button("선택지 1 삭제").isDisabled());
  await input("기본값").selectOption({ label: "manual" });
  await button("+ 선택지").click();
  await input("선택값 2").fill("third");
  await input("선택지 번역 키 2").selectOption("common.auto");
  await input("선택값 2").fill("manual");
  await page.getByRole("alert").filter({ hasText: /선택값은 중복 없이/ }).waitFor();
  assert.ok(await button("패치 다운로드").isDisabled());
  await input("선택값 2").fill("third");
  await page
    .locator(".comparison")
    .getByText(/사라진 선택값/)
    .waitFor();
  await page
    .locator(".comparison")
    .getByText(/새로 사용할/)
    .waitFor();
  const choices = page.locator(".choice-summary tbody tr");
  assert.equal(await choices.count(), 2);
  assert.deepEqual(await choices.evaluateAll(rows => rows.map(row =>
    Array.from(row.cells, cell => cell.firstChild.textContent)
  )), [["1", "auto", "manual"], ["2", "manual", "third"]]);
  assert.equal(await page.locator('.choice-summary td[data-change="true"]').count(), 2);
  for (const width of [1100, 360]) {
    await page.setViewportSize({ width, height: 830 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: out + "/choices-" + width + ".png", fullPage: true });
  }
  await page.setViewportSize({ width: 1100, height: 830 });
  await button("이 필드 복원").click();
  await page.getByText("변경 없음 · 0 B").waitFor();
  assert.equal(await input("선택값 1").inputValue(), "auto");
  await input("필드 검색").fill("limit");
  await page.locator(".row").click();
  const impact = page.getByRole("region", { name: "저장 영향" });
  await input("기본값").fill("20");
  await input("최댓값").fill("20");
  await impact.getByText("저장값 확인 1건").waitFor();
  await impact.getByText("상속값 변경 1건").waitFor();
  await button("패치 검토").click();
  await page.locator("footer:focus").waitFor();
  for (const width of [1100, 360]) {
    await page.setViewportSize({ width, height: 830 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await impact.screenshot({ path: out + "/impact-" + width + ".png" });
  }
  await page.setViewportSize({ width: 1100, height: 830 });
  await input("필드 검색").fill("mode");
  await page.locator(".row").click();
  await button("limit 필드로 이동 · 저장값 확인").click();
  assert.equal(await input("필드 검색").inputValue(), "");
  assert.equal(await input("기본값").inputValue(), "20");
  await input("최댓값").fill("100");
  await input("기본값").fill("35");
  await page.locator("pre").waitFor();
  assert.equal(await impact.locator('[data-risk="high"]').count(), 0);
  assert.equal(await page.locator(".delta strong").textContent(), "35");
  await button("이 필드 복원").click();
  await page.getByText("변경 없음 · 0 B").waitFor();
  assert.equal(await input("기본값").inputValue(), "10");
  assert.equal(await impact.count(), 0);
  await page.locator(".group").first().click();
  await button("+ number").click();
  await page.locator(".group").last().click();
  await page.locator('[role="alert"] button').click();
  assert.equal(await input("필드 ID").inputValue(), "");
  for (const [key, value] of [
    ["필드 ID", "count"],
    ["바인딩 키", "count"],
    ["저장 경로 (단일 키)", "count"],
    ["최솟값", "1"],
    ["최댓값", "50"],
  ])
    await input(key).fill(value);
  await input("라벨 번역 키").selectOption("settings.limit");
  await page.getByText(/Invalid default/).waitFor();
  assert.ok(await button("패치 다운로드").isDisabled());
  await input("기본값").fill("5");
  await page.locator("pre").waitFor();
  for (const width of [1100, 360]) {
    await page.setViewportSize({ width, height: 830 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: out + "/" + width + ".png", fullPage: true });
  }
  const download = page.waitForEvent("download");
  await button("패치 다운로드").click();
  const patch = join(tmp, "edit.patch");
  await (await download).saveAs(patch);
  assert.equal(readFileSync(file, "utf8"), original);
  writeFileSync(file, original + "\n");
  await button("패치 다운로드").click();
  await page.getByText(/원본이 변경/).waitFor();
  assert.equal(await impact.count(), 0);
  assert.ok(await button("패치 다운로드").isDisabled());
  writeFileSync(file, original);
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, { cwd: entry, timeout: 120000, stdio: "inherit" });
  run("git", "apply", "--check", patch);
  run("git", "apply", patch);
  const before = join(tmp, "before.mjs"),
    manual = join(tmp, "manual.mjs");
  writeFileSync(before, original);
  writeFileSync(
    manual,
    original.replace(
      "    ],\n  },",
      '      {id:"count",binding:{key:"count",path:["count"]},label:"settings.limit",type:"number",default:5,min:1,max:50},\n    ],\n  },',
    ),
  );
  assert.equal(schemaDiff(before, file).status, "compatible");
  assert.equal(schemaDiff(manual, file).status, "unchanged");
  const { fingerprint } = definition(file);
  writeFileSync(join(entry, "inputs.json"), JSON.stringify({ local: 42 }));
  const spec = join(entry, "case.json");
  writeFileSync(
    spec,
    JSON.stringify({
      format: 1,
      definition: "dslyx/definition.mjs",
      fingerprint,
      fixture: "inputs.json",
      scenario: "normal",
      surface: "settings",
      steps: [
        { action: "input", field: "count", input: "local" },
        { action: "apply" },
        {
          action: "expect",
          state: "ready",
          operations: 1,
          field: "count",
          value: "local",
          explicit: true,
        },
      ],
    }),
  );
  const result = await replay(spec);
  assert.equal(result.status, "passed", JSON.stringify(result));
  run("npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline");
  run("npm", "run", "typecheck");
  run("npm", "run", "build");
  console.log("Field patch, manual equivalence, schema diff, replay, typecheck and build passed");

  const columns = original
    .replace('id: "general",', 'id: "general", repeat: { rows: "rules", order: "ruleOrder" },')
    .replace('id: "advanced",', 'id: "advanced", repeat: { rows: "limits", order: "limitOrder" },')
    .replace('type: "select",', 'type: "select", when: { key: "enabled" },');
  writeFileSync(file, columns);
  await page.reload();
  await page.getByText("변경 없음 · 0 B").waitFor();
  await input("필드 검색").fill("limit");
  await page.locator(".row").click();
  await page.getByText("advanced의 모든 행에 적용됩니다.").waitFor();
  assert.equal(await button("+ number").count(), 0);
  assert.equal(await button("위로").count(), 0);
  assert.equal(await button("아래로").count(), 0);
  await input("최댓값").fill("50");
  await impact.getByText("advanced의 모든 행", { exact: false }).waitFor();
  await input("필드 검색").fill("mode");
  await page.locator(".row").click();
  await page.locator(".binding").getByText("enabled", { exact: true }).waitFor();
  await button("+ 선택지").click();
  await input("선택값 3").fill("extra");
  await input("선택지 번역 키 3").selectOption("settings.note");
  await impact.getByText("general의 모든 행", { exact: false }).waitFor();
  await button("limit 필드로 이동 · 저장값 확인").click();
  assert.equal(await input("최댓값").inputValue(), "50");
  for (const width of [1100, 360]) {
    await page.setViewportSize({ width, height: 830 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: out + "/columns-" + width + ".png", fullPage: true });
  }
  const columnDownload = page.waitForEvent("download");
  await button("패치 다운로드").click();
  const columnPatch = join(tmp, "columns.patch");
  await (await columnDownload).saveAs(columnPatch);
  assert.equal(readFileSync(file, "utf8"), columns);
  run("git", "apply", "--check", columnPatch);
  run("git", "apply", columnPatch);
  const next = definition(file).categories;
  assert.equal(next[1].items[0].max, 50);
  assert.equal(next[0].items[1].options[2].value, "extra");
  assert.equal(next[0].items[1].when, "enabled");
  writeFileSync(
    join(entry, "columns.mts"),
    `
import type { SettingsEditor } from "./dslyx/vendor/contract.mjs";
declare const editor: SettingsEditor;
const mode = editor.target("mode", "same");
const limit = editor.target("limit", "same");
editor.set(mode, "extra");
editor.set(limit, 40);
const choice: "auto" | "manual" | "extra" | undefined = editor.read(mode);
const n: number | undefined = editor.read(limit);
`,
  );
  run("npm", "run", "typecheck");
  run("npm", "run", "build");
  run("git", "apply", "-R", columnPatch);
  assert.equal(readFileSync(file, "utf8"), columns);
  console.log("Repeated column editing, impact, typed bindings, build and rollback passed");
} finally {
  await browser?.close();
  await server?.close();
  rmSync(tmp, { recursive: true, force: true });
}
