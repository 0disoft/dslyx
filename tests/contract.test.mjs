import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";
import { scaffold } from "../src/scaffold.mjs";
import { update } from "../src/update.mjs";
import { digest } from "../src/ownership.mjs";

const contract = "dslyx/vendor/contract.d.mts";
const definition = "dslyx/definition.mjs";
async function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), "dslyx-contract-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, "dsh-demo");
  await scaffold("create", dir, "settings", true);
  return dir;
}

// Use one long-lived editor session and a fresh CLI process against the same tsconfig.
function diagnostics(t, dir) {
  const config = ts.readConfigFile(join(dir, "tsconfig.json"), ts.sys.readFile);
  assert.equal(config.error, undefined);
  const project = ts.parseJsonConfigFileContent(config.config, ts.sys, dir);
  assert.deepEqual(project.errors, []);
  const service = ts.createLanguageService({
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCurrentDirectory: () => dir,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    getCompilationSettings: () => project.options,
    getScriptFileNames: () => project.fileNames,
    getScriptVersion: (path) => digest(ts.sys.readFile(path) ?? ""),
    getScriptSnapshot(path) {
      const text = ts.sys.readFile(path);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
  });
  t.after(() => service.dispose());
  return (expected) => {
    const errors = project.fileNames.flatMap((file) => [
      ...service.getSyntacticDiagnostics(file),
      ...service.getSemanticDiagnostics(file),
    ]);
    const editor = errors
      .map((d) => {
        const pos = d.file.getLineAndCharacterOfPosition(d.start);
        return [
          relative(dir, d.file.fileName).replaceAll("\\", "/"),
          pos.line + 1,
          pos.character + 1,
          d.code,
        ];
      })
      .sort();
    const cli = spawnSync(
      process.execPath,
      [resolve("node_modules/typescript/bin/tsc"), "-p", ".", "--pretty", "false"],
      { cwd: dir, encoding: "utf8" },
    );
    const ci = Array.from(
      cli.stdout.matchAll(/^(.+?)\((\d+),(\d+)\): error TS(\d+):/gm),
      ([, file, line, col, code]) => [file.replaceAll("\\", "/"), +line, +col, +code],
    ).sort();
    assert.equal(cli.status, expected.length ? 2 : 0, cli.stdout + cli.stderr);
    assert.deepEqual(ci, editor, cli.stdout);
    assert.deepEqual(
      editor.map(([file, line]) => [file, line]),
      expected.sort(),
      cli.stdout,
    );
  };
}
test("generated JS and TS consumers agree on IDs, per-field types, choices and translation keys after edits", async (t) => {
  const dir = await fixture(t);
  const js = join(dir, "checked.mjs"),
    mts = join(dir, "example.mts");
  const goodJS = `// @ts-check
/** @param {import("./dslyx/vendor/contract.mjs").SettingsEditor} editor */
export function edit(editor) {
  editor.set(editor.target("enabled"), true);
  editor.set(editor.target("limit"), 12);
}`;
  const goodTS = `import type {FieldId, Choice, Values, SettingsEditor, Translator} from "./dslyx/vendor/contract.mjs";
declare const editor: SettingsEditor, store: Translator;
const id: FieldId = "note";
const mode: Choice<"mode"> = "manual";
const values: Values = {enabled:true,mode,limit:7,note:"메모"};
editor.set(editor.target(id), values.note);
store.t("settings.note");
store.t("common.enabled");`;
  writeFileSync(js, goodJS);
  writeFileSync(mts, goodTS);
  const compare = diagnostics(t, dir);
  compare([]);
  writeFileSync(js, goodJS.replace("true", '"yes"').replace('"limit"', '"limti"'));
  writeFileSync(
    mts,
    goodTS +
      `
editor.set(editor.target("missing"), 1);
editor.set(editor.target("limit"), "7");
editor.set(editor.target("mode"), "unknown");
store.t("settings.typo");
editor.unset(editor.target("gone"));`,
  );
  compare([
    ["checked.mjs", 4],
    ["checked.mjs", 5],
    ["checked.mjs", 5],
    ["example.mts", 9],
    ...[9, 10, 11, 12, 13].map((n) => ["example.mts", n]),
  ]);
  const path = join(dir, definition);
  const source = readFileSync(path, "utf8");
  const declaration = readFileSync(join(dir, contract));
  writeFileSync(js, goodJS);
  writeFileSync(mts, goodTS);
  for (const eol of ["\n", "\r\n"]) {
    const edited = source
      .replace(/\r?\n/g, eol)
      .replace(/^.*id: "note".*\r?\n/m, "")
      .replace(/^.*"settings\.note":.*\r?\n/gm, "");
    assert.doesNotMatch(edited, /id: "note"|"settings\.note":/);
    writeFileSync(path, edited);
    compare([
      ["example.mts", 3],
      ["example.mts", 5],
      ["example.mts", 6],
      ["example.mts", 6],
      ["example.mts", 7],
    ]);
  }
  writeFileSync(path, source.replace('value: "manual"', 'value: "custom"'));
  compare([["example.mts", 4]]);
  writeFileSync(mts, goodTS.replace('"manual"', '"custom"'));
  compare([]);
  assert.deepEqual(readFileSync(join(dir, contract)), declaration);
});
test("definition diagnostics include missing choices, mismatched defaults and misspelled labels", async (t) => {
  const dir = await fixture(t);
  const path = join(dir, definition);
  const source = readFileSync(path, "utf8");
  const compare = diagnostics(t, dir);
  const line = (part) => source.split("\n").findIndex((l) => l.includes(part)) + 1;
  writeFileSync(
    path,
    source
      .replace('label: "settings.limit"', 'label: "settings.limti"')
      .replace('default: "auto"', 'default: "missing"'),
  );
  compare([
    [definition, line('label: "settings.limit"')],
    [definition, line("ValidDefaults")],
  ]);
  writeFileSync(path, source.replace(/options: \[[\s\S]*?\],/, "options: [],"));
  compare([[definition, line("options:")]]);
});
test("the declaration is a tracked vendor file, never a snapshot of user IDs", async (t) => {
  const dir = await fixture(t);
  const path = join(dir, contract);
  const metadata = JSON.parse(readFileSync(join(dir, ".dslyx/settings.json"), "utf8"));
  assert.equal(metadata.files[contract].owner, "vendor");
  assert.equal(metadata.files[contract].sha256, digest(readFileSync(path)));
  const edit = readFileSync(path, "utf8") + "\n// local edit\n";
  writeFileSync(path, edit);
  const result = await update(dir, { write: true });
  assert.equal(result.changes.find((c) => c.file === contract).status, "modified");
  assert.equal(readFileSync(path, "utf8"), edit);
});

test("repeated fields require the correct group, stable row and value type", async (t) => {
  const dir = await fixture(t);
  const path = join(dir, definition);
  const source = readFileSync(path, "utf8");
  const group = {
    id: "rules",
    label: "common.settings",
    repeat: { rows: "byId", order: "order" },
    items: [
      {
        id: "weight",
        binding: { key: "limitPerRow", path: ["amount"] },
        label: "settings.limit",
        type: "number",
        default: 10,
      },
    ],
  };
  writeFileSync(path, source.replace("]);", JSON.stringify(group) + "]);"));
  const example = join(dir, "repeat.mts");
  const good = `import type {SettingsEditor} from "./dslyx/vendor/contract.mjs";
declare const editor: SettingsEditor;
const key=editor.addRow("rules");
const target=editor.target("weight",key);
editor.set(target,42);
editor.moveRow("rules",key);
editor.removeRow("rules",key);`;
  writeFileSync(example, good);
  const compare = diagnostics(t, dir);
  compare([]);
  writeFileSync(
    example,
    good +
      `
editor.target("weight");
editor.set(target,"42");
editor.addRow("unknown");
editor.target("limit",key);`,
  );
  compare([8, 9, 10, 11].map((n) => ["repeat.mts", n]));
});
