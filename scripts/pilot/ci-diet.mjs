import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { runWeb } from "../host.mjs";
import Schema from "@deepseek-ai/schemastery";
import { createConfig } from "../../src/schema.mjs";
import { planInteger } from "dslyx/integer";

const [cli, source] = process.argv.slice(2);
assert.ok(
  cli && source,
  "Pass a DSH executable and a CI Diet checkout with installed dependencies",
);
const pin = "7a3b57780f75f17e909c0667c81f72fb4d557f30";
const root = mkdtempSync(join(homedir(), ".dslyx-diet-"));
const host = "src/dsh/host/plugin.ts",
  fields = "src/client/fields.ts",
  shared = "src/shared/preview.ts";
const text = (file) => readFileSync(file, "utf8");
function replace(file, key, value) {
  const input = text(file);
  assert.equal(input.split(key).length, 2, key);
  writeFileSync(
    file,
    input.replace(key, () => value),
  );
}
async function install(dir, common) {
  const file = (f) => join(dir, f);
  const captions = [
    "Preview retention (days)",
    "미리보기 보존(일)",
    "预览保留（天）",
    "पूर्वावलोकन अवधि (दिन)",
    "Retención de vistas previas (días)",
    "Conservation des aperçus (jours)",
  ];
  let i = 0;
  const locale = file("src/client/i18n.ts");
  writeFileSync(
    locale,
    text(locale).replace(
      /^  "field.storagePlanDays":.*$/gm,
      (line) => line + '\n  "field.previewDays": ' + JSON.stringify(captions[i++]) + ",",
    ),
  );
  assert.equal(i, 6);
  const config = "export const Config = Schema.object({";
  const list = "export const SETTINGS_FIELDS: readonly SettingField[] = [";
  function definition(max) {
    const item = { id: "previewDays", type: "number", integer: true, min: 1, max, default: 7 };
    const plan = planInteger(item, "schemastery-volatile");
    assert.equal(plan.status, "ready");
    const config = createConfig(Schema, [
      {
        id: "storage",
        label: "storage",
        items: [
          {
            ...item,
            label: "field.previewDays",
            binding: { key: item.id, path: [item.id] },
          },
        ],
      },
    ]);
    assert.equal(config({}).previewDays.get(), item.default);
    assert.throws(() => config({ previewDays: max + 1 }));
    return plan;
  }
  if (common) {
    const plan = definition(30);
    writeFileSync(file(shared), plan.source);
    replace(
      file(host),
      config,
      `import {Setting, Limits} from "../../shared/preview.ts";
${config}
  [Setting.key]: ${plan.schema},`,
    );
    replace(
      file(fields),
      list,
      `import {Setting, Limits} from "../shared/preview.ts";
${list}
  {key:Setting.key,group:"storage",kind:"number",min:Limits.min,max:Limits.max,integer:true},`,
    );
  } else {
    replace(
      file(host),
      config,
      config + "\n  previewDays: Schema.number().min(1).max(30).step(1).default(7).volatile(),",
    );
    replace(
      file(fields),
      list,
      list +
        '\n  { key:"previewDays", group:"storage", kind:"number", min:1, max:30, integer:true },',
    );
  }
  return () => {
    if (common) replace(file(shared), definition(30).source, definition(60).source);
    else {
      replace(
        file(host),
        "previewDays: Schema.number().min(1).max(30)",
        "previewDays: Schema.number().min(1).max(60)",
      );
      replace(file(fields), "min:1, max:30", "min:1, max:60");
    }
  };
}
async function exercise(dir, phase) {
  return runWeb(resolve(cli), dir + "-profile", {
    resume: phase !== 1,
    prepare: () => (phase === 1 ? [dir] : []),
    async run({ page, button }) {
      await button("Account menu").click();
      await page.getByRole("menuitem", { name: /^Settings/ }).click();
      await button("CI Diet").click();
      await page.locator("#ci-diet-tab-storage").click();
      const input = page.locator("#ci-diet-previewDays");
      const saved = await input.inputValue();
      assert.equal(saved, String([0, 7, 30, 60][phase]));
      if (phase === 3) return { saved };
      const max = phase * 30;
      assert.equal(await input.getAttribute("max"), String(max));
      const save = page.locator(".ci-diet-save");
      await input.fill(String(max + 1));
      await save.click();
      await page.locator("#ci-diet-error-previewDays").waitFor();
      await input.fill(String(max));
      await save.click();
      await page.locator(".ci-diet-status[role=status]").filter({ hasText: "Saved" }).waitFor();
      assert.equal(await input.inputValue(), String(max));
      return { saved };
    },
  });
}
async function measure(name) {
  const dir = join(root, name);
  execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", resolve(source), dir]);
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  run("git", "checkout", "-q", "--detach", pin);
  cpSync(resolve(source, "node_modules"), join(dir, "node_modules"), {
    recursive: true,
    verbatimSymlinks: true,
  });
  const files = () =>
    run("git", "ls-files", "-mo", "--exclude-standard").trim().split("\n").filter(Boolean);
  function build() {
    const start = performance.now();
    run("npm", "run", "build");
    return {
      ms: Math.round(performance.now() - start),
      bytes: statSync(join(dir, "client/index.js")).size,
    };
  }
  const original = build();
  assert.deepEqual(files(), []);
  const start = performance.now();
  const expand = await install(dir, name === "shared");
  const setupMs = +(performance.now() - start).toFixed(2);
  const added = files(),
    before = added.map((f) => text(join(dir, f)));
  const initial = build();
  if (name === "shared") {
    assert.deepEqual([...added].sort(), [fields, host, shared, "src/client/i18n.ts"].sort());
    assert.doesNotMatch(text(join(dir, "client/index.js")), /require\(["']\.\.\/shared\/preview/);
  }
  console.log(name, { original, added, setupMs, initial });
  const one = await exercise(dir, 1);
  const change = performance.now();
  expand();
  const editMs = +(performance.now() - change).toFixed(2);
  const changed = added.filter((f, i) => before[i] !== text(join(dir, f)));
  const updated = build();
  console.log(name, { changed, editMs, updated });
  assert.equal(changed.length, name === "shared" ? 1 : 2);
  const two = await exercise(dir, 2),
    three = await exercise(dir, 3);
  console.log(name, one, two, three);
}
try {
  await measure("native");
  await measure("shared");
} finally {
  rmSync(root, { recursive: true, force: true });
}
