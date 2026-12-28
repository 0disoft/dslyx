// Exercise only a disposable copy of the pinned generator, never a user's plugin.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { check } from "../../src/check.mjs";
import { missingTitle } from "../control.mjs";

export async function translationDemo(page, out) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-demo-"));
  try {
    execFileSync(
      process.execPath,
      [resolve("node_modules/create-dsh-kit/index.mjs"), "dsh-demo", "--author", "dslyx", "--yes"],
      { cwd: root },
    );
    const dir = join(root, "dsh-demo");
    const file = join(dir, "src/client/index.tsx");
    const fixed = readFileSync(file, "utf8")
      .replace(
        'zh: { "panel.title": "dsh-demo"',
        `ko: { "panel.title": "알림 설정", "panel.body": "작업 완료 시 알림을 받습니다." },
  zh: { "panel.title": "通知设置"`,
      )
      .replace("一个 DeepSeek Harness 插件。", "任务完成时接收通知。");
    const report = [];
    for (const broken of [true, false]) {
      writeFileSync(file, broken ? missingTitle(fixed) : fixed);
      const result = check(dir);
      assert.equal(result.errors, broken ? 3 : 0);
      assert.equal(result.warnings, 0);
      const { outputFiles } = await build({
        stdin: {
          resolveDir: dir,
          contents: `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {apply} from "./src/client/index.tsx";
    let copy, Page;
    apply({ effect:fn=>fn(),locale:{register:(_,dict)=>copy=dict},
     slots:{inject:(_,fn)=>fn(),register:(slot,view)=>{if(slot.name==="main")Page=view;}}});
    for(const panel of document.querySelectorAll("section")){
     const t=key=>copy[panel.lang][key]??key;
     createRoot(panel).render(React.createElement(Page,{t}));
    }
   `,
        },
        bundle: true,
        write: false,
        nodePaths: [resolve("node_modules")],
        jsx: "automatic",
        define: { "process.env.NODE_ENV": '"production"' },
      });
      await page.goto("about:blank");
      const stage = broken ? "missing" : "fixed";
      const location = result.diagnostics[0];
      const label = broken
        ? location.file +
          " · " +
          location.line +
          ":" +
          location.column +
          " · missing.title · en / ko / zh"
        : "panel.title · 0 errors";
      await page.setContent(
        `<style>body{font:16px system-ui;background:#f5f6fb;color:#182345;margin:26px}main{width:max-content}article{display:flex;gap:18px;margin:20px 0}section{background:white;border-radius:10px;margin-top:8px}small{color:#445480}</style><main><strong>${label}</strong>` +
          ["ko", "zh"]
            .map(
              (locale) =>
                "<article>" +
                [360, 760]
                  .map(
                    (w) =>
                      "<div><small>" +
                      locale +
                      " · " +
                      w +
                      'px</small><section lang="' +
                      locale +
                      '" style="width:' +
                      w +
                      'px"></section></div>',
                  )
                  .join("") +
                "</article>",
            )
            .join("") +
          "</main>",
      );
      await page.addScriptTag({ content: outputFiles[0].text });
      await page.locator("h1").nth(3).waitFor();
      const titles = await page.locator("h1").allTextContents();
      assert.deepEqual(
        titles,
        broken ? Array(4).fill("missing.title") : ["알림 설정", "알림 설정", "通知设置", "通知设置"],
      );
      assert.ok(
        await page
          .locator("section")
          .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth === el.clientWidth)),
      );
      report.push({ stage, element: "main section h1", titles, result });
      await page.locator("main").screenshot({ path: join(out, stage + ".png") });
    }
    writeFileSync(join(out, "translation.json"), JSON.stringify(report, null, 2) + "\n");
    console.log("Generated TSX title, missing and fixed, ko/zh at 360/760px passed");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
