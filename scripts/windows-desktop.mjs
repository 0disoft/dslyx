import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { scaffold } from "../src/scaffold.mjs";
import { runWeb } from "./host.mjs";

const name = "dsh-dslyx-options";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const parent = resolve("artifacts/release", version);
mkdirSync(parent, { recursive: true });
const output = mkdtempSync(join(parent, "desktop-"));
const temp = mkdtempSync(join(tmpdir(), "dslyx-options-"));
const plugin = join(temp, name);
function npm(cwd, ...args) {
  return execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd, encoding: "utf8", timeout: 150000,
  }).trim();
}

async function web(cli, installed) {
  for (const resume of [false, true]) {
    await runWeb(cli, join(temp, "web"), {
      resume,
      prepare: () => resume ? [] : [installed],
      async run({ page, button }) {
        await button("Account menu").click();
        await page.getByRole("menuitem", { name: /^Settings/ }).click();
        const dialog = page.getByRole("dialog", { name: "Settings" });
        await dialog.getByText(name, { exact: true }).first().click();
        const panel = dialog.locator(".dslyx-page");
        const language = panel.locator("select[data-dslyx-select=language]");
        const currency = panel.getByLabel("Display currency", { exact: true });
        const legacy = panel.getByLabel("Previous currency", { exact: true });
        assert.equal(await currency.inputValue(), resume ? "KRW" : "auto");
        assert.equal(await legacy.inputValue(), "RETIRED");
        assert.equal(await legacy.locator("option:disabled:checked").count(), 1);
        if (resume) return;
        await language.selectOption("ko");
        await panel.getByLabel("표시 통화", { exact: true }).waitFor();
        await language.selectOption("en");
        await currency.press("ArrowDown");
        assert.equal(await currency.inputValue(), "KRW");
        await button("Apply").click();
        await button("Apply").waitFor({ state: "detached" });
      },
    });
  }
  console.log("Web save and restart passed. Windows desktop remains unverified.");
}

try {
  assert.ok((await scaffold("create", plugin, "settings", true)).written);
  for (const file of ["definition.mjs", "settings.mjs"])
    copyFileSync(join("fixtures/windows-desktop", file), join(plugin, "dslyx", file));
  const manifest = join(plugin, "package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  pkg.version = version;
  pkg.files = ["index.js", "lib/client.js", "cordis.patch.yml", "locale",
    "dslyx/definition.mjs", "dslyx/vendor/schema.mjs"];
  delete pkg.scripts;
  delete pkg.devDependencies;
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", plugin]);
  // Build using the repository's pinned tooling, without shipping development dependencies.
  const { build } = await import("esbuild");
  await build({ entryPoints: [join(plugin, "client.mjs")], bundle: true,
    outfile: join(plugin, "lib/client.js") });
  writeFileSync(manifest, JSON.stringify(pkg, null, 2));
  const file = npm(plugin, "pack", "--silent", "--ignore-scripts", "--pack-destination", output);
  const archive = join(output, file);
  const hash = createHash("sha256").update(readFileSync(archive)).digest("hex");
  const consumer = join(temp, "consumer");
  mkdirSync(consumer);
  writeFileSync(join(consumer, "package.json"), '{"private":true}');
  npm(consumer, "install", "--ignore-scripts", "--no-audit", "--no-fund", archive);
  const installed = join(consumer, "node_modules", name);
  execFileSync(process.execPath, ["index.js"], { cwd: installed });
  assert.ok(readFileSync(join(installed, "lib/client.js"), "utf8").includes("CanvasText"));
  if (process.argv[2]) await web(resolve(process.argv[2]), installed);
  npm(consumer, "uninstall", "--ignore-scripts", "--no-audit", "--no-fund", name);
  writeFileSync(archive + ".sha256", hash + "  " + file + "\n");
  console.log(archive, hash);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
