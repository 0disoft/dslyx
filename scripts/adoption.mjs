// Compare two ways to wire identical synthetic content to the same dslyx primitives.
import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { scaffold } from "../src/scaffold.mjs";

const cases = [
  ["Blindspot", "settings", ["Missing rows", "Atomic writes", "Delayed response"]],
  ["CI Diet", "settings", ["Show summary", "Review changes"]],
  ["Natural Korean", "settings", ["Use guidelines", "Apply tone", "Limit length"]],
  [
    "Peak Guard",
    "list",
    [
      ["Provider A", "10:00–13:00"],
      ["Provider B", "15:00–19:00"],
    ],
  ],
  [
    "Wings of Freedom",
    "list",
    [
      ["Synthetic request A", "200 · mock"],
      ["Synthetic request B", "404 · mock"],
    ],
  ],
  ["Breeder", "custom", 'h("dl",null,h("dt",null,"Verified"),h("dd",null,"4 / 5"))'],
  ["VibeSign", "custom", 'h("pre",null,"Draft release notes")'],
  ["ChatGPT Connect", "custom", 'h("output",null,"Demo connection · offline")'],
  ["Prompt Queue", "custom", 'h("textarea",{defaultValue:"Sample draft"})'],
];

function content(kind, data) {
  if (kind === "custom") return "function Body(){const h=React.createElement;return " + data + ";}";
  if (kind === "list")
    return (
      "const rows=" + JSON.stringify(data.map(([title, detail], id) => ({ id, title, detail }))) + ";"
    );
  const items = data.map((label, i) => ({ id: "item" + i, label }));
  return (
    "const categories=" +
    JSON.stringify([{ id: "main", label: "common.general", items }]) +
    ';const renderItem=({controlId})=>React.createElement("input",{id:controlId,type:"checkbox"});'
  );
}

function wiring(kind, after) {
  const args = { settings: "{categories,renderItem}", list: "rows", custom: "Body" };
  if (after)
    return `import { ${kind} } from "./vendor/${kind}.mjs";
 export function mount(ctx,React,id){
   CONTENT
   ${kind}(ctx,React,id,${args[kind]});
 }`;
  const source = (name) => JSON.stringify(resolve("src/" + name + ".mjs"));
  const panel =
    kind === "settings"
      ? `
 createSettingsUI(React).registerPages(ctx,{
   pages:[{id,label:id,categories}],store,options:()=>({renderItem})
 });`
      : `
 const { LanguagePicker,useLanguage }=createLanguageUI(React);
 const h=React.createElement;
 ${kind === "list" ? "const Body=listBody(React,rows);" : ""}
 function Panel(){
   const {locale}=useLanguage(store);
   return h("section",{lang:locale,className:"dslyx-starter"}, h("style",null,starterStyles),
      h("div",{className:"dslyx-title"},h("h2",null,id),h(LanguagePicker,{store})),h(Body,{store}));
 }
 registerSurfaces(ctx,{id,settings:Panel});`;
  return `import {createI18n} from ${source("i18n")};
 ${
   kind === "settings"
     ? `import {createSettingsUI} from ${source("react")};`
     : `import {createLanguageUI} from ${source("react")};
 import {registerSurfaces} from ${source("host")};
 import {starterStyles} from ${source("starter")};`
 }
 ${kind === "list" ? `import {listBody} from ${source("starter")};` : ""}
 export function mount(ctx,React,id){
   CONTENT
   const store=createI18n({pluginId:id,host:ctx.locale});
   ctx.effect(()=>store.dispose);
   ${panel}
 }`;
}

async function measure(dir, kind, data, after) {
  const glue = wiring(kind, after);
  const code = glue.replace("CONTENT", content(kind, data));
  const file = join(dir, "panel.mjs");
  const times = [];
  let text, files;
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    const dest = join(dir, String(i));
    mkdirSync(dest);
    writeFileSync(join(dest, "package.json"), "{}");
    files = 1;
    if (after) files = (await scaffold("add", dest, kind, true)).written;
    const entry = after ? join(dest, "dslyx", kind + ".mjs") : join(dest, "panel.mjs");
    writeFileSync(entry, code);
    const bundle = await build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      format: "esm",
      write: false,
    });
    times.push(performance.now() - start);
    text = bundle.outputFiles[0].text;
  }
  writeFileSync(file, text);
  const { mount } = await import(pathToFileURL(file));
  let view, dispose;
  mount(
    {
      effect: (fn) => (dispose = fn()),
      slots: { inject: (_, fn) => fn(), register: (_, component) => (view = component) },
    },
    React,
    "demo",
  );
  const html = renderToStaticMarkup(React.createElement(view));
  dispose();
  const lines = glue.split("\n").filter((line) => line.trim() && !line.includes("CONTENT")).length;
  const calls = glue.match(
    /\b(?:createI18n|effect|createSettingsUI|registerPages|createLanguageUI|registerSurfaces|settings|list|custom)\(/g,
  ).length;
  return {
    html,
    files,
    lines,
    calls,
    bytes: Buffer.byteLength(text),
    ms: times
      .slice(1)
      .sort((a, b) => a - b)[2]
      .toFixed(1),
  };
}
const root = mkdtempSync(join(tmpdir(), "dslyx-adopt-"));
try {
  for (const [name, kind, data] of cases) {
    const results = [];
    for (const after of [false, true]) {
      const dir = mkdtempSync(join(root, "sample-"));
      results.push(await measure(dir, kind, data, after));
    }
    const [before, after] = results;
    assert.equal(after.html, before.html);
    assert.ok(before.lines > after.lines && before.calls > after.calls);
    const values = ["files", "lines", "calls", "bytes", "ms"].map((k) => before[k] + " → " + after[k]);
    console.log("|" + [name, kind, ...values].join("|") + "|");
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
