import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { generate } from "./control.mjs";
import { runWeb } from "./host.mjs";
import { fixture } from "./web-fixture.mjs";

const manual = "dslyx-manual";
const generated = "dsh-fixture";
function buildTemplate(root) {
  const { cwd, run } = generate(root);
  symlinkSync(resolve("."), join(cwd, "node_modules/dslyx"), "dir");
  copyFileSync("fixtures/integration/client.tsx", join(cwd, "src/client/index.tsx"));
  writeFileSync(
    join(cwd, "tsconfig.client.json"),
    JSON.stringify({ extends: "./tsconfig.json", include: ["src"] }),
  );
  const config = join(cwd, "tsdown.config.ts");
  const original = readFileSync(config, "utf8");
  const updated = original.replace(
    "deps: { neverBundle: ['react', 'react/jsx-runtime'] }",
    'deps: { ...clientDeps, onlyBundle: ["dslyx"], onlyImport: ["react"] }',
  );
  assert.notEqual(updated, original, "Expected the pinned tsdown template");
  writeFileSync(config, 'import { clientDeps } from "dslyx/tsdown"\n' + updated);
  run("node_modules/.bin/tsc", ["-p", "tsconfig.client.json"]);
  run("npm", ["run", "build"]);
  run(process.execPath, ["scripts/check.mjs"]);
  return cwd;
}

function scenario(cwd) {
  return {
    async prepare(dir) {
      mkdirSync(join(dir, ".config"));
      mkdirSync(join(dir, "Documents"));
      writeFileSync(join(dir, ".config/user-dirs.dirs"), 'XDG_DOCUMENTS_DIR="$HOME/Documents"\n');
      const one = await fixture(dir, manual, "fixtures/integration/manual.js");
      const two = join(dir, generated);
      mkdirSync(two);
      for (const file of ["lib", "package.json", "cordis.patch.yml", "locale", "icon.svg"])
        cpSync(join(cwd, file), join(two, file), { recursive: true });
      for (const [dest, extra] of [
        [one, []],
        [two, ["@deepseek-ai/dsh-client-ui-conversation"]],
      ]) {
        const path = join(dest, "package.json");
        const pkg = JSON.parse(readFileSync(path));
        pkg.dsh.client.inject = ["@deepseek-ai/dsh-client-ui-settings", ...extra];
        writeFileSync(path, JSON.stringify(pkg));
      }
      return [one, two];
    },
    async observe(page) {
      await page.addInitScript(() => {
        window.events = [];
        for (const name of ["load", "dispose", "pong"])
          window.addEventListener("dslyx-" + name, (e) => window.events.push([name, e.detail]));
      });
    },
    async run({ page, button, profile }) {
      const editor = page.getByRole("textbox", { name: "Prompt", exact: true });
      const manager = (id) => page.getByText(id, { exact: true }).first().click();
      const configure = (id) => button("Configure " + id);
      const text = (value) => page.getByText(value, { exact: true });
      async function ping(expected) {
        const result = await page.evaluate(() => {
          const start = window.events.length;
          window.dispatchEvent(new Event("dslyx-ping"));
          return window.events
            .slice(start)
            .filter((e) => e[0] === "pong")
            .map((e) => e[1])
            .sort();
        });
        assert.deepEqual(result, expected.slice().sort());
      }
      async function verifySettings() {
        await button("Account menu").click();
        await page.getByRole("menuitem", { name: /^Settings/ }).click();
        const dialog = page.getByRole("dialog", { name: "Settings" });
        await dialog.getByText("Demo connection", { exact: true }).click();
        await dialog.getByRole("region", { name: "Connection settings" }).waitFor();
        await dialog.getByText("Drafts", { exact: true }).click();
        await dialog.getByRole("textbox", { name: "Prompt", exact: true }).waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
      }
      const ids = [manual, generated];
      await button("Demo offline").click();
      await button("Demo connected").waitFor();
      await text("Drafts").first().click();
      await editor.fill("A local draft");
      await button("Plugins").click();
      await manager(manual);
      await configure(manual).click();
      await editor.waitFor();
      assert.equal(await editor.inputValue(), "A local draft");
      await manager(generated);
      await configure(generated).click();
      await button("Demo connected").waitFor();
      await verifySettings();

      await ping(ids);
      const paths = [
        join(profile, "node_modules", manual, "client.js"),
        join(profile, "node_modules", generated, "lib/client.js"),
      ];
      const sources = paths.map((path) => readFileSync(path, "utf8"));
      for (const source of sources) {
        // Exercise the two trusted fixture factories without depending on a bundler's variable names.
        const imports = [];
        const load = ({ factory }) =>
          factory((id) => {
            imports.push(id);
            return {};
          });
        runInNewContext(source, { window: { __ModuleLoader__: { load } } }, { timeout: 1000 });
        assert.ok(imports.includes("react"));
        assert.ok(imports.every((id) => ["react", "react/jsx-runtime"].includes(id)));
        assert.doesNotMatch(
          source,
          /__CLIENT_INTERNALS_DO_NOT_USE|react\.production\.js|react\.development\.js/,
        );
      }
      // Change a generation marker in the two emitted artifacts. No refresh or HMR mock.
      for (let i = 1; i <= 10; i++) {
        for (const [n, path] of paths.entries()) {
          writeFileSync(path, sources[n].replace("generation-0", "generation-" + i));
        }
        await page.waitForFunction(
          ([ids, i]) =>
            ids.every((id) =>
              window.events.some(
                ([type, detail]) =>
                  type === "load" && detail[0] === id && detail[1] === "generation-" + i,
              ),
            ),
          [ids, i],
          { timeout: 12000 },
        );
        await ping(ids);
        if (i === 1 || i === 2) {
          await manager(manual);
          await configure(manual).click();
          if (i === 1) await text("Dedicated row settings").waitFor();
          else await editor.waitFor();
        }
      }
      const events = await page.evaluate(() => window.events);
      for (const id of ids) {
        assert.equal(events.filter(([type, detail]) => type === "dispose" && detail === id).length, 10);
        assert.equal(events.filter(([type, detail]) => type === "load" && detail[0] === id).length, 11);
      }
      await verifySettings();
      await manager(manual);
      await configure(manual).waitFor();
      const patch = join(profile, "cordis.patch.yml");
      const original = readFileSync(patch);
      writeFileSync(patch, ids.map((id) => "- id: " + id + "\n  disabled: true\n").join(""));
      await page.waitForFunction(
        (ids) =>
          ids.every(
            (id) =>
              window.events.filter(([type, detail]) => type === "dispose" && detail === id).length ===
              11,
          ),
        ids,
        { timeout: 12000 },
      );
      await configure(manual).waitFor({ state: "detached" });
      await manager(generated);
      assert.equal(await configure(generated).count(), 0);
      await ping([]);
      await button("Account menu").click();
      await page.getByRole("menuitem", { name: /^Settings/ }).click();
      const dialog = page.getByRole("dialog", { name: "Settings" });
      await dialog.waitFor();
      for (const label of ["Drafts", "Demo connection"])
        assert.equal(await dialog.getByText(label, { exact: true }).count(), 0);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      writeFileSync(patch, original);
      await configure(generated).waitFor();
      await ping(ids);
      await verifySettings();
      return { reloads: 10, manager: true, callbacks: 1 };
    },
  };
}

const paths = process.argv.slice(2);
assert.ok(paths.length);
const root = mkdtempSync(join(homedir(), ".dslyx-integration-"));
try {
  const cwd = buildTemplate(root);
  for (const [i, path] of paths.entries()) {
    const cli = resolve(path);
    const version = execFileSync(cli, ["--version"], {
      encoding: "utf8",
      cwd: root,
      env: { HOME: root, PATH: process.env.PATH },
    }).trim();
    console.log(version, await runWeb(cli, join(root, String(i)), scenario(cwd)));
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
