import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { generate } from "./control.mjs";
import { runWeb } from "./host.mjs";

const root = mkdtempSync(join(homedir(), ".dslyx-starters-"));
function cli(...args) {
  return JSON.parse(execFileSync(process.execPath, [resolve("bin/dslyx.mjs"), ...args, "--json"]));
}
try {
  const dirs = [];
  for (const layout of ["settings", "list", "custom"]) {
    const cwd = join(root, "dsh-" + layout);
    const args = ["create", cwd, "--template", layout];
    assert.ok(cli(...args).written);
    execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd });
    if (layout === "settings") execFileSync("npm", ["run", "typecheck"], { cwd });
    execFileSync("npm", ["run", "build"], { cwd });
    assert.equal(cli(...args).written, 0);
    dirs.push(cwd);
  }
  const { cwd, run } = generate(root);
  const args = ["add", cwd, "--feature", "settings"];
  assert.equal(cli(...args).written, 0);
  assert.equal(cli(...args, "--write").written, 3);
  assert.equal(cli(...args, "--write").written, 0);
  const entry = join(cwd, "src/client/index.tsx");
  const source = readFileSync(entry, "utf8");
  const start = "export function apply(ctx: any): void {";
  assert.ok(source.includes(start));
  writeFileSync(
    entry,
    'import * as React from "react";\nimport { mount } from "../../dslyx/settings.mjs";\n' +
      source.replace(start, start + "\n  mount(ctx, React, NAME);"),
  );
  const pkg = join(cwd, "package.json");
  const meta = JSON.parse(readFileSync(pkg));
  meta.dsh.client.inject = ["@deepseek-ai/dsh-client-ui-settings"];
  writeFileSync(pkg, JSON.stringify(meta, null, 2));
  const test = join(cwd, "tests/client.test.ts");
  writeFileSync(
    test,
    readFileSync(test, "utf8")
      .replace(
        "locale: {",
        `locale: {
      getLocale() {
        return { active: "en" };
      },
      subscribe() {
        return () => {};
      },`,
      )
      .replace(
        'expect(ctx.slots).toContain("main");',
        'expect(ctx.slots).toContain("main");\n    expect(ctx.slots).toContain("settings.section");',
      ),
  );
  run("npm", ["run", "verify"]);
  dirs.push(cwd);
  console.log("Three standalone builds and create-dsh-kit verify passed");
  for (const [index, path] of process.argv.slice(2).entries()) {
    console.log(
      await runWeb(resolve(path), join(root, "host-" + index), {
        prepare: () => dirs,
        async run({ page, button, names }) {
          await button("Account menu").click();
          await page.getByRole("menuitem", { name: /^Settings/ }).click();
          const dialog = page.getByRole("dialog", { name: "Settings" });
          for (const name of names) {
            await dialog.getByText(name, { exact: true }).first().click();
            await dialog.getByRole("heading", { name, exact: true }).waitFor();
            if (name === "dsh-list") {
              const search = dialog.getByRole("searchbox");
              async function checkSelection(name) {
                const active = dialog.locator(".dslyx-list li button[aria-pressed=true]");
                assert.equal(await active.innerText(), name);
                assert.equal(await active.getAttribute("tabindex"), "0");
                assert.equal(await dialog.locator(".dslyx-list li button[tabindex='0']").count(), 1);
              }
              await search.fill("B");
              await dialog.getByRole("heading", { name: "Sample B" }).waitFor();
              await checkSelection("Sample B");
              await search.fill("nonexistent");
              assert.equal(await dialog.getByRole("article").count(), 0);
              await search.fill("");
              await search.press("ArrowDown");
              await button("Sample A").press("End");
              assert.ok(await button("Sample B").evaluate((el) => el === document.activeElement));
              await checkSelection("Sample B");
              await button("Sample B").press("ArrowUp");
              await dialog.getByRole("heading", { name: "Sample A" }).waitFor();
              await checkSelection("Sample A");
              await button("Sample B").click();
              await checkSelection("Sample B");
              await dialog.getByText("Synthetic request · 404", { exact: true }).waitFor();
            } else if (name === "dsh-custom") {
              const draft = dialog.getByLabel("Draft", { exact: true });
              await draft.fill("Example");
              await button("Read").click();
              assert.equal(await dialog.locator(".dslyx-reading").innerText(), "Example");
              await button("Edit").click();
              assert.equal(await draft.inputValue(), "Example");
              const count = dialog.locator(".dslyx-caption span:last-child");
              for (const text of ["한글😀e\u0301", "초안 📝\n".repeat(20000), ""]) {
                if (text.length > 100000) {
                  // Set the full multiline fixture in one native input event.
                  await draft.evaluate((el, value) => {
                    const setter = Object.getOwnPropertyDescriptor(
                      HTMLTextAreaElement.prototype,
                      "value",
                    ).set;
                    setter.call(el, value);
                    el.dispatchEvent(new InputEvent("input", { bubbles: true }));
                  }, text);
                } else await draft.fill(text);
                const expected = Array.from(text).length + " characters";
                assert.equal(await count.textContent(), expected);
                await button("Read").click();
                assert.equal(await count.textContent(), expected);
                await button("Edit").click();
                assert.equal(await draft.inputValue(), text);
              }
            } else {
              await dialog.getByRole("checkbox", { name: "Enabled" }).check();
              if (name === "dsh-settings") {
                const mode = dialog.getByLabel("Mode", { exact: true });
                assert.equal(await mode.inputValue(), "auto");
                await mode.selectOption("manual");
              }
              await dialog.getByRole("tab", { name: "Advanced" }).click();
              if (name === "dsh-settings") {
                await dialog.getByLabel("Limit").fill("1.5");
                assert.ok(await button("Apply").isDisabled());
                await dialog.getByLabel("Limit").fill("8");
                const note = dialog.getByLabel("Note", { exact: true });
                await note.fill("a".repeat(81));
                assert.ok(await button("Apply").isDisabled());
                await note.fill("Example");
                assert.ok(await button("Apply").isEnabled());
              } else await dialog.getByLabel("Limit").fill("8");
              await dialog.getByLabel("Language", { exact: true }).selectOption("ko");
              await dialog.getByRole("tab", { name: "고급" }).waitFor();
              if (name === "dsh-settings") {
                assert.equal(await dialog.getByLabel("한도", { exact: true }).inputValue(), "8");
                assert.equal(await dialog.getByLabel("메모", { exact: true }).inputValue(), "Example");
                await dialog.getByRole("tab", { name: "일반" }).click();
                assert.equal(await dialog.getByLabel("모드", { exact: true }).inputValue(), "manual");
              }
            }
          }
          return { names };
        },
      }),
    );
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
