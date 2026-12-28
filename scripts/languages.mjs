import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { runWeb } from "./host.mjs";

async function fixture(dir, id) {
  const dest = join(dir, id);
  mkdirSync(dest);
  const pkg = JSON.parse(readFileSync("fixtures/settings/package.json"));
  pkg.name = id;
  writeFileSync(join(dest, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(dest, "index.js"), 'export const name = "' + id + '"; export function apply() {}');
  writeFileSync(
    join(dest, "cordis.patch.yml"),
    "- insert:\n    - id: " + id + "\n      name: " + id + "\n",
  );
  await build({
    entryPoints: ["fixtures/languages/client.js"],
    bundle: true,
    define: { PLUGIN_ID: JSON.stringify(id) },
    outfile: join(dest, "client.js"),
  });
  return dest;
}

function scenario(ids) {
  const events = [];
  const patch = (disabled) =>
    disabled.map((id) => "- id: " + id + "\n  disabled: true\n").join("") || "[]\n";
  return {
    async prepare(dir, profile) {
      writeFileSync(join(profile, "cordis.patch.yml"), patch(ids.slice(1)));
      return Promise.all(ids.map((id) => fixture(dir, id)));
    },
    async observe(page) {
      await page.exposeFunction("fixtureEvent", (e) => events.push(e));
      await page.addInitScript(() =>
        addEventListener("language-fixture", (e) => window.fixtureEvent(e.detail)),
      );
    },
    async run({ page, button, profile }) {
      const [first, second, third] = ids;
      const file = join(profile, "cordis.patch.yml");
      const nav = (id) => page.getByText(id, { exact: true });
      await button("Account menu").click();
      await page.getByText("Settings", { exact: true }).first().click();
      await nav(first).waitFor();
      assert.equal(events[0].id, first);
      const initial = events[0];
      for (const lang of ["ko", "hi"]) assert.ok(!initial.languages.includes(lang));
      writeFileSync(file, patch([third]));
      await nav(second).waitFor();
      writeFileSync(file, patch([]));
      await nav(third).waitFor();
      await nav(second).click();
      const panel = page.getByRole("region", { name: second });
      const instruction = panel.getByLabel("Instruction");
      const picker = panel.locator("select").first();
      if (second === "dslyx-blindspot") await instruction.selectOption("ja");
      assert.equal(await picker.locator("option").count(), 11);
      await picker.selectOption("ko");
      await panel.getByText("설정 저장").waitFor();
      if (second === "dslyx-blindspot") assert.equal(await instruction.inputValue(), "ja");
      if (second === "dslyx-breeder") await panel.getByText("켜짐").waitFor();
      if (second === "dslyx-diet") {
        await nav("dslyx-review").click();
        await page
          .locator("output")
          .filter({ hasText: /^설정$/ })
          .waitFor();
        await nav(second).click();
      }
      writeFileSync(file, patch([first]));
      await nav(first).waitFor({ state: "detached" });
      await panel.getByText("설정 저장").waitFor();
      const removed = events.find((e) => e.type === "removed" && e.id === first);
      for (const lang of ["ko", "hi"])
        assert.equal(removed.languages.filter((id) => id === lang).length, 1);
      await nav(third).click();
      const other = page.getByRole("region", { name: third });
      assert.equal(await other.locator("select").first().inputValue(), "auto");
      await other.getByText("Save", { exact: true }).waitFor();
      writeFileSync(file, patch(ids));
      await nav(third).waitFor({ state: "detached" });
      assert.deepEqual(events.at(-1).languages, initial.languages);
      writeFileSync(file, patch([first]));
      await nav(second).click();
      await panel.getByText("설정 저장").waitFor();
      assert.ok(events.every((e) => e.active === initial.active));
      // Host changes are intentional only after the plugin isolation checks.
      await nav(third).click();
      await other.getByText("Save", { exact: true }).waitFor();
      await button("Host fr").click();
      await other.getByText("Enregistrer", { exact: true }).waitFor();
      await nav(second).click();
      await panel.getByText("설정 저장").waitFor();
      await button("Host en").click();
      await nav(third).click();
      await other.getByText("Save", { exact: true }).waitFor();
      return { ids, transitions: events.length };
    },
  };
}
const paths = process.argv.slice(2);
assert.ok(paths.length, "Pass one or more DSH executables");
const root = mkdtempSync(join(homedir(), ".dslyx-languages-"));
try {
  let n = 0;
  for (const path of paths) {
    const cli = resolve(path);
    const version = execFileSync(cli, ["--version"], {
      encoding: "utf8",
      cwd: root,
      env: { HOME: root, PATH: process.env.PATH },
    }).trim();
    const ids = ["dslyx-diet", "dslyx-breeder", "dslyx-blindspot"];
    for (let i = 0; i < 3; i++) {
      console.log(version, await runWeb(cli, join(root, String(n++)), scenario(ids.slice())));
      ids.push(ids.shift());
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
