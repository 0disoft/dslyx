import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { generate } from "./control.mjs";
import { runWeb } from "./host.mjs";
import { doctor } from "../src/doctor.mjs";
import { scaffold } from "../src/scaffold.mjs";

const cli = process.argv[2];
assert.ok(cli, "Pass the DSH executable");
const root = mkdtempSync(join(homedir(), ".dslyx-doctor-"));
try {
  const esm = join(root, "dsh-standalone");
  await scaffold("create", esm, "settings", true);
  execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: esm });
  execFileSync("npm", ["run", "build"], { cwd: esm });
  const { cwd, run } = generate(root);
  assert.equal(doctor(cwd).status, "ready");
  await scaffold("add", cwd, "settings", true);
  assert.equal(doctor(cwd).status, "missing");
  const entry = join(cwd, "src/client/index.tsx");
  const head = "export function apply(ctx: any): void {";
  writeFileSync(
    entry,
    'import * as React from "react";\nimport { mount } from "../../dslyx/settings.mjs";\n' +
      readFileSync(entry, "utf8")
        .replace(head, head + "\n  mount(ctx, React, NAME);")
        .replace('["slots", "locale"]', '["slots", "locale", "configForms"]'),
  );
  const pkg = join(cwd, "package.json");
  const meta = JSON.parse(readFileSync(pkg));
  meta.dsh.client.inject = ["@deepseek-ai/dsh-client-ui-settings"];
  writeFileSync(pkg, JSON.stringify(meta));
  assert.equal(doctor(cwd).storage, "demo");
  // Explicit fixture-only integration. doctor must never perform this migration.
  cpSync(join(esm, "dslyx"), join(cwd, "dslyx"), { recursive: true });
  // The copied persistent mount must not inherit the old demo record.
  const stale = doctor(cwd);
  assert.equal(stale.status, "unknown");
  assert.equal(stale.storage, "unknown");
  const recordFile = ".dslyx/settings.json";
  const metadata = JSON.parse(readFileSync(join(esm, recordFile), "utf8"));
  metadata.files = Object.fromEntries(
    Object.entries(metadata.files).filter(([file]) => file.startsWith("dslyx/")),
  );
  writeFileSync(join(cwd, recordFile), JSON.stringify(metadata));
  const host = join(cwd, "src/host/index.ts");
  writeFileSync(
    host,
    readFileSync(host, "utf8") +
      `
import z from "@deepseek-ai/schemastery";
import { categories } from "../../dslyx/definition.mjs";
import { createConfig } from "../../dslyx/vendor/schema.mjs";
export const Config = createConfig(z, categories);
`,
  );
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "@deepseek-ai/schemastery@3.20.2-alpha.3",
  ]);
  run("npm", ["run", "typecheck", "--", "--allowJs"]);
  run("npm", ["run", "build"]);
  const dirs = [esm, cwd];
  for (const path of dirs) {
    const report = doctor(path);
    console.log(report);
    assert.equal(report.status, "connected");
    assert.equal(report.storage, "wired");
  }
  for (const resume of [false, true]) {
    console.log(
      await runWeb(resolve(cli), join(root, "host"), {
        resume,
        prepare: () => (resume ? [] : dirs),
        async run({ page, button }) {
          await button("Account menu").click();
          await page.getByRole("menuitem", { name: /^Settings/ }).click();
          const dialog = page.getByRole("dialog", { name: "Settings" });
          for (const [i, name] of ["dsh-standalone", meta.name].entries()) {
            await dialog.getByText(name, { exact: true }).click();
            await dialog.getByRole("heading", { name, exact: true }).waitFor();
            await dialog.getByRole("tab", { name: "Advanced" }).click();
            const limit = dialog.getByLabel("Limit", { exact: true });
            const value = String(41 + i);
            assert.equal(await limit.inputValue(), resume ? value : "10");
            if (!resume) {
              await limit.fill(value);
              await button("Apply").click();
              await button("Use inherited value · Limit").waitFor();
              await button("Apply").waitFor({ state: "detached" });
            }
          }
          return { resume };
        },
      }),
    );
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
