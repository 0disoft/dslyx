import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { planInteger } from "dslyx/integer";

export const labels = {
  en: "Personal instruction rows",
  ko: "개인 지침 입력칸 줄 수",
  zh: "个人指令输入框行数",
  hi: "निजी निर्देशों की पंक्तियाँ",
  es: "Filas de instrucciones personales",
  fr: "Lignes des instructions personnelles",
};

function replace(file, marker, replacement) {
  const input = readFileSync(file, "utf8");
  assert.equal(input.split(marker).length, 2, file + ": expected exactly one " + marker);
  writeFileSync(
    file,
    input.replace(marker, () => replacement),
  );
}

// Only edit disposable checkouts of the pinned plugin. Keep its document and mutation pipeline.
export async function install(dir, shared) {
  const schema = join(dir, "src/v1/schema.ts");
  const panel = join(dir, "client/panel.js");
  const instructions = join(dir, "client/instructions.js");
  const definition = join(dir, "src/v1/personal.ts");
  const field = "personalRows";
  function plan(max) {
    const result = planInteger(
      { id: field, type: "number", integer: true, min: 2, max, default: 2 },
      "zod-optional",
    );
    assert.equal(result.status, "ready");
    return result;
  }
  if (shared) {
    await build({
      stdin: {
        contents: `export {validateCategories} from "./src/starter.mjs";
        export {validate} from "./src/fields.mjs";`,
        resolveDir: process.cwd(),
      },
      bundle: true,
      format: "esm",
      minify: true,
      outfile: join(dir, "scripts/fields.mjs"),
    });
    const entry = 'import { build } from "esbuild";';
    replace(
      join(dir, "scripts/client.mjs"),
      entry,
      entry +
        `
import { validateCategories, validate } from "./fields.mjs";
import { categories } from "../dist/v1/personal.js";
for (const {items} of validateCategories(categories)) {
  for (const item of items) {
    if (item.type !== "number" || validate(item, item.default)) throw Error("Invalid numeric setting " + item.id);
  }
}`,
    );
    writeFileSync(
      definition,
      plan(6).source +
        `export const categories = [{id: "basic", label: "stepBasic", items: [{...field, binding: {key: field.id, path: [field.id]}}]}];
export const messages = ${JSON.stringify(Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, { personalRows: v }])), null, 2)};
`,
    );
    const key = "export function languageOf(locale) {";
    replace(
      join(dir, "client/dictionary.js"),
      key,
      `import { messages } from "../dist/v1/personal.js";
for (const [locale, text] of Object.entries(messages)) Object.assign(dictionaries[locale], text);
` + key,
    );
  } else {
    // Follow the existing budgetRange pattern, including reuse in the browser.
    for (const [locale, label] of Object.entries(labels)) {
      const key = '  "ui": {';
      replace(
        join(dir, "locale", locale + ".json"),
        key,
        key + '\n    "personalRows": ' + JSON.stringify(label) + ",",
      );
    }
  }
  const start = "export const schema = z.strictObject({";
  replace(
    schema,
    start,
    shared
      ? `import {field} from "./personal.js";
${start}
  [field.id]: ${plan(6).schema},`
      : `export const rowRange = Object.freeze({min: 2, max: 6});
${start}
  personalRows: z.int().min(rowRange.min).max(rowRange.max).optional(),`,
  );
  const quick = "function QuickStyle({ doc, settings, change, select }) {";
  replace(
    panel,
    quick,
    (shared
      ? 'import {field as rows} from "../dist/v1/personal.js";'
      : 'import {rowRange} from "../dist/v1/schema.js";') +
      "\n" +
      quick,
  );
  const basic = "    h(Instructions, {\n      basic: true,";
  const id = shared ? "rows.id" : JSON.stringify(field);
  const value = `doc[${id}] ?? ${shared ? "rows.default" : "2"}`;
  replace(
    panel,
    basic,
    `    doc.instructions?.some?.(item => item?.id === "personal") &&
      h("label", {className:"nk-choice"}, t(${shared ? "rows.label" : id}),
        h("input", {
          ${shared ? 'type: rows.type, min: rows.min, max: rows.max, step: rows.integer ? 1 : "any"' : 'type: "number", ...rowRange, step: 1'},
          value: ${value},
          onChange: e => change({[${id}]: e.target.value === "" ? undefined : e.target.valueAsNumber})
        })),
${basic}
      rows: ${value},`,
  );
  replace(instructions, "function Body({ title,", "function Body({ rows, title,");
  replace(instructions, "rows: placeholder ? 2 : 3,", "rows: rows ?? 3,");
  replace(instructions, "  basic = false,", "  rows,\n  basic = false,");
  replace(
    instructions,
    '        title: t("personal"),',
    '        rows,\n        title: t("personal"),',
  );
  return () =>
    shared
      ? replace(definition, plan(6).source, plan(8).source)
      : replace(schema, "max: 6", "max: 8");
}
