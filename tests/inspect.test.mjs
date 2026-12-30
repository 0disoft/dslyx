import { test } from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { inspectProject } from "../src/inspect.mjs";
import { check } from "../src/check.mjs";
import { doctor } from "../src/doctor.mjs";

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-inspect-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pkg = {
    name: "dsh-demo",
    type: "module",
    dsh: { client: { inject: ["@deepseek-ai/dsh-client-ui-settings"] } },
  };
  for (const [file, text] of Object.entries({ "package.json": JSON.stringify(pkg), ...files })) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}
const entry = (imports, body = "attach(ctx);") =>
  imports + '\nexport const inject=["slots","locale"];\nexport function apply(ctx){' + body + "}";
const register =
  'export function attach(host){host.slots.register({name:"settings.section",id:"demo"},Panel)}';
const attach = 'import {attach} from "./view.js";';
const words =
  'export const ns="menu";export const words={en:{title:"Hello {who}"},ko:{title:"안녕 {who}"}};';
const input =
  'import {ns,words} from "./words.js"; locale.register(ns,words); export const tr=locale.bind(ns);';
const cases = [
  ["named import", attach, register],
  [
    "renamed import",
    'import {start as attach} from "./view.js";',
    register.replace("attach", "start"),
  ],
  [
    "default declaration",
    'import attach from "./view.js";',
    register.replace("export", "export default"),
  ],
  [
    "default expression",
    'import attach from "./view.js";',
    register.replace("export ", "") + ";export default attach;",
  ],
  ["namespace member", 'import * as lib from "./view.js";const attach=lib.attach;', register],
  ["named local export", attach, register.replace("export ", "") + ";export {attach};"],
  [
    "const alias",
    attach,
    'export const attach=(host)=>host.slots.register({name:"settings.section",id:"demo"},Panel)',
  ],
  ["unique extension", 'import {attach} from "./view";', register],
  ["ESM barrel", attach, 'export {attach} from "./leaf.js";'],
];
for (const [name, imports, body] of cases)
  test(name + " maps a context to its registration", (t) => {
    const root = project(t, { "client.js": entry(imports), "view.js": body, "leaf.js": register });
    const result = inspectProject(root);
    assert.deepEqual(
      result.registrations.map((r) => [r.slot, r.id]),
      [["settings.section", "demo"]],
    );
    assert.equal(doctor(root).status, "connected");
    assert.equal(result.registrations[0].path[0].file, "client.js");
  });
test("entry and services re-exported through three barrels retain locations", (t) => {
  const root = project(t, {
    "client.js": 'export {apply,inject} from "./a.js";',
    "a.js": 'export {apply,inject} from "./b.js";',
    "b.js": 'export {init as apply,inject} from "./c.js";',
    "c.js": entry(attach).replace("function apply", "function init"),
    "view.js": register,
  });
  const [row] = inspectProject(root).registrations;
  assert.deepEqual(
    row.path.filter((p) => p.target).map((p) => p.target),
    ["a.js", "b.js", "c.js", "view.js"],
  );
  assert.deepEqual([row.file, row.line, row.column], ["view.js", 1, 30]);
  assert.equal(doctor(root).status, "connected");
});
test("bound alias links calls and dictionary entries across named re-exports", (t) => {
  const root = project(t, {
    "client.ts": 'import {say} from "./a.ts";\nsay("title",{who:"A"});',
    "a.ts": 'export {t as say} from "./b.ts";',
    "b.ts": 'export {tr as t} from "./locale.ts";',
    "locale.ts": input,
    "words.js": words,
  });
  const [row] = inspectProject(root).translations;
  assert.deepEqual(
    [row.file, row.line, row.column, row.key, row.namespace],
    ["client.ts", 2, 1, "title", "menu"],
  );
  assert.equal(row.binding.file, "locale.ts");
  assert.deepEqual(
    row.via.map((p) => p.target),
    ["a.ts", "b.ts", "locale.ts"],
  );
  assert.deepEqual(
    row.definitions.map((d) => [d.locale, d.file, d.registration.file, d.via[0].target]),
    [
      ["en", "words.js", "locale.ts", "words.js"],
      ["ko", "words.js", "locale.ts", "words.js"],
    ],
  );
  assert.deepEqual(check(root).diagnostics, []);
});
test("check and inspect distinguish file metadata from UI keys and literal registered keys", (t) => {
  const root = project(t, {
    "locale/en.json": JSON.stringify({
      meta: { title: "Plugin", description: "Description" },
      ui: { menu: { title: "Open" } },
    }),
    "client.js": 'locale.register("menu", {en: {"ui.literal": "Text"}});' +
      'const tr = locale.bind("menu"); tr("menu.title"); tr("meta.title"); tr("ui.literal");',
  });
  const { translations } = inspectProject(root);
  assert.deepEqual(
    translations.map((row) => [row.key, row.namespace, row.definitions.map((d) => d.file)]),
    [
      ["menu.title", "menu", ["locale/en.json"]],
      ["meta.title", "menu", []],
      ["ui.literal", "menu", ["client.js"]],
    ],
  );
  assert.deepEqual(check(root).diagnostics.map((d) => [d.namespace, d.key]), [["menu", "meta.title"]]);
});

test("cross-file missing placeholders are reported at the referencing module", (t) => {
  const root = project(t, {
    "client.ts": 'import {tr} from "./locale.ts"; tr("title");',
    "locale.ts": input,
    "words.js": words,
  });
  assert.deepEqual(
    check(root).diagnostics.map((d) => [d.file, d.code]),
    [["client.ts", "missing-argument"]],
  );
});
test("imported shorthand dictionaries and keys resolve through constants", (t) => {
  const root = project(t, {
    "client.js": 'import {en,key} from "./dict.js";locale.register("n",{en});t(key);',
    "dict.js": 'export const en={a:"A"};export const key="absent"',
  });
  assert.deepEqual(
    check(root).diagnostics.map((d) => [d.file, d.key, d.code]),
    [["client.js", "absent", "missing-key"]],
  );
});
for (const [name, body] of [
  ["local function", 'function t(x){return x} t("unrelated")'],
  ["arrow", 'const t=x=>x;t("unrelated")'],
  ["imported utility", 'import {t} from "./util.js";t("unrelated")'],
  ["shadowed parameter", 'import {tr as t} from "./locale.ts"; function log(t){t("unrelated")}'],
  ["shadowed const", 'import {tr as t} from "./locale.ts"; {const t=fn;t("unrelated")}'],
])
  test(name + " does not create a translation", (t) => {
    const root = project(t, {
      "client.js": body,
      "util.js": "export function t(v){return v}",
      "locale.ts": input,
      "words.js": words,
    });
    assert.equal(inspectProject(root).translations.length, 0);
    assert.equal(check(root).calls, 0);
  });
for (const [reason, imports, files = {}] of [
  ["external", 'import {attach} from "other"'],
  ["dynamic-import", 'const attach=import("./view.js")'],
  ["outside-scope", 'import {attach} from "../view.js"'],
  ["unresolved-module", attach],
  ["unresolved-export", attach, { "view.js": "export const other=1" }],
  [
    "ambiguous-module",
    'import {attach} from "./view"',
    { "view.js": register, "view.ts": register },
  ],
  [
    "ambiguous-binding",
    attach + 'import {attach} from "./leaf.js"',
    { "view.js": register, "leaf.js": register },
  ],
  ["unsupported-export", attach, { "view.js": 'export * from "./leaf.js"', "leaf.js": register }],
  [
    "cycle",
    attach,
    {
      "view.js": 'export {attach} from "./leaf.js"',
      "leaf.js": 'export {attach} from "./view.js"',
    },
  ],
  ["cycle", attach, { "view.js": "export function attach(host){attach(host)}" }],
])
  test(reason + " is inconclusive for " + imports, (t) => {
    const root = project(t, { "client.js": entry(imports), ...files });
    const result = inspectProject(root);
    assert.ok(
      result.unresolved.some((d) => d.reason === reason),
      JSON.stringify(result),
    );
    assert.deepEqual(result.registrations, []);
    assert.equal(doctor(root).status, "unknown");
  });
test("a conditional or delayed helper cannot prove registration", (t) => {
  for (const code of [
    "if(enabled)attach(ctx);",
    "if(disabled)return;attach(ctx);",
    "later(()=>attach(ctx));",
    "attach?.(ctx);",
  ]) {
    const root = project(t, { "client.js": entry(attach, code), "view.js": register });
    assert.equal(doctor(root).status, "unknown");
    assert.deepEqual(inspectProject(root).registrations, []);
  }
});
test("a junction does not expose external registration or dictionary", (t) => {
  const other = project(t, { "view.js": register, "words.js": words });
  const root = project(t, {
    "client.js": entry(attach.replace("./view", "./link/view")),
    "i18n.js": input.replace("./words", "./link/words"),
  });
  symlinkSync(other, join(root, "link"), "junction");
  assert.equal(doctor(root).status, "unknown");
  assert.equal(inspectProject(root).imports.length, 0);
  assert.equal(check(root).errors, 0);
});
test("static namespace and slot ID reach a registration in an injected callback", (t) => {
  const root = project(t, {
    "client.js": entry(attach),
    "view.js":
      'import {ns} from "./words.js";export function attach(c){c.slots.inject("main",()=>c.slots.register({name:"main",key:ns},View))}',
    "words.js": words,
  });
  assert.equal(inspectProject(root).registrations[0].id, "menu");
});
test("inspect JSON is deterministic, does not execute code or mutate files", (t) => {
  const root = project(t, {
    "client.js": entry(attach),
    "view.js": register + ';throw Error("never execute");',
    "words.js": words,
  });
  const scan = () =>
    readdirSync(root)
      .sort()
      .map((f) => [f, readFileSync(join(root, f))]);
  const before = scan();
  const run = () =>
    spawnSync(process.execPath, ["bin/dslyx.mjs", "inspect", root, "--json"], { encoding: "utf8" });
  const a = run(),
    b = run();
  assert.equal(a.status, 0, a.stdout);
  assert.equal(a.stdout, b.stdout);
  assert.deepEqual(JSON.parse(a.stdout), inspectProject(root));
  assert.deepEqual(scan(), before);
});

test("default plugin with imported shorthand hooks resolves static slot options", (t) => {
  const root = project(t, {
    "client.js": 'import {apply,inject} from "./hooks.js";export default {apply,inject};',
    "hooks.js":
      'export const inject=["slots","locale"];const name="settings.section";const opts={name,id:"demo"};export function apply(ctx){ctx.slots.register(opts, Panel)}',
  });
  assert.deepEqual(
    inspectProject(root).registrations.map(({ slot, id }) => [slot, id]),
    [["settings.section", "demo"]],
  );
});

test("runtime namespace cannot borrow a matching definition", (t) => {
  const root = project(t, {
    "client.js":
      'locale.register("menu",{en:{title:"Hi"}}); const tr=locale.bind(getNs());tr("title");',
  });
  const result = inspectProject(root);
  assert.equal(result.translations[0].namespace, null);
  assert.deepEqual(result.translations[0].definitions, []);
  assert.ok(result.unresolved.some((x) => x.reason === "ambiguous-namespace"));
});

const traced = (t, body) => inspectProject(project(t, { "client.js": entry("", body) }));
const slotsOf = (report) => report.registrations.map(({ slot, id }) => [slot, id]);

test("const aliases, destructuring and get resolve only the current slots service", (t) => {
  const report = traced(
    t,
    `
 const service="slots", one=ctx.get(service), two=one;
 const {slots: third}=ctx;
 two.register({name:"settings.section",id:"prefs"}, Panel);
 third.register({name:"main",key:"page"},Page);
 ctx.get("locale").register({name:"main",key:"wrong"},Page);
 function other(ctx){ctx.slots.register({name:"main",key:"shadow"}, Page)}
 other(mock);
 `,
  );
  assert.deepEqual(slotsOf(report), [
    ["settings.section", "prefs"],
    ["main", "page"],
  ]);
});

test("a fixed registration table records source rows, spread precedence and nested lifecycle", (t) => {
  const report = traced(
    t,
    `
 const s=ctx.get("slots"), id="tool";
 if(!s)return;
 const rows=[
 ["sidebar.panellist",{id},Icon],
 ["main",{key:id},Page],
 ];
 for(const [name, opts, view] of rows)
 ctx.effect(()=>s.inject(name,()=>s.register({name,id:"old",...opts},view)));
 `,
  );
  assert.deepEqual(slotsOf(report), [
    ["sidebar.panellist", "tool"],
    ["main", "tool"],
  ]);
  assert.deepEqual(
    report.registrations.map((r) => r.path[1].line),
    [7, 8],
  );
  assert.ok(report.registrations.every((r) => r.line === 11));
});

test("calls to a local registration wrapper retain independent argument bindings", (t) => {
  const report = traced(
    t,
    `
 function add(name,component,opts={}) {
 ctx.slots.inject(name,()=>ctx.slots.register({name,id:"initial",...opts},component));
 }
 add("settings.section",Panel,{id:"override"});
 add("conversation.input.dock",Dock);
 add("settings.models.footer",Footer,dynamicOptions);
 `,
  );
  assert.deepEqual(slotsOf(report), [
    ["settings.section", "override"],
    ["conversation.input.dock", "initial"],
  ]);
  assert.deepEqual(
    report.registrations.map((r) => r.path[1].line),
    [7, 8],
  );
  assert.ok(report.unresolved.some((x) => x.reason === "dynamic-registration"));
});

test("equivalent effect and direct fallback invoke the same registration once", (t) => {
  const register =
    'const setup=()=>ctx.slots.inject("main",()=>ctx.slots.register({name:"main",key:"demo"},View));';
  const call = "if(ctx.effect!==undefined)ctx.effect(setup);else ";
  assert.deepEqual(slotsOf(traced(t, register + call + "setup();")), [["main", "demo"]]);
  assert.deepEqual(slotsOf(traced(t, register + call + "different();")), []);
});

for (const [name, body] of [
  ["guarded call", "if(enabled) register();"],
  ["conditional return", "if(!enabled)return; register();"],
  ["deferred callback", "later(register);"],
  ["different injection", 's.inject("settings.section",register);'],
  ["unknown ID", "register(dynamicId);"],
  ["optional call", "register?.();"],
  [
    "changed arguments",
    'const opts={name:"main",key:"old"};opts.key=getKey();s.register(opts,View);',
  ],
  [
    "mutable table",
    'const rows=[["main","old"]];rows.pop();for(const [name,key] of rows)s.register({name,key},View);',
  ],
  ["unknown table", "for(const [name,key] of getRows())s.register({name,key},View);"],
  [
    "loop control",
    'for(const [name,key] of [["main","old"]]){if(stop)break;s.register({name,key},View)}',
  ],
  [
    "mutated alias",
    'const opts={name:"main",key:"old"};Object.assign(opts,other);s.register(opts,View);',
  ],
  ["optional receiver", 's?.register({name:"main",key:"demo"},View);'],
]) {
  test(name + " does not prove a slot", (t) => {
    const wrapper = /(?:^|[^.])\bregister\b/.test(body)
      ? 'const register=(key="demo")=>s.register({name:"main",key},View);'
      : "";
    const report = traced(t, "const s=ctx.slots;" + wrapper + body);
    assert.deepEqual(report.registrations, []);
    assert.ok(report.unresolved.some((x) => x.reason.endsWith("registration")));
  });
}

test("static IDs reach an imported context wrapper and dynamic callers stay unresolved", (t) => {
  const root = project(t, {
    "client.js": entry(attach, 'attach(ctx,"first");attach(ctx,readId());'),
    "view.js":
      'export function attach(app,id){const host=app; const slots=host.slots;slots.register({name:"settings.section",id},View)}',
  });
  const result = inspectProject(root);
  assert.deepEqual(slotsOf(result), [["settings.section", "first"]]);
  assert.ok(result.unresolved.some((x) => x.reason === "dynamic-registration"));
  assert.equal(result.registrations[0].file, "view.js");
  assert.equal(result.registrations[0].path[0].file, "client.js");
});
test("constant object rows and captured disposer preserve distinct registrations", (t) => {
  const report = traced(
    t,
    `
 const slots=ctx.slots;
 for(const item of [{name:"main",key:"one"},{name:"main",key:"two"}]){
 const stop=slots.register(item,Panel);
 }
 `,
  );
  assert.deepEqual(slotsOf(report), [
    ["main", "one"],
    ["main", "two"],
  ]);
});

test("verify shares a source scan only within one check and inspect pair", async (t) => {
  const { verify } = await import("../src/verify.mjs");
  const { default: fs } = await import("node:fs");
  const { syncBuiltinESMExports } = await import("node:module");
  const root = project(t, { "client.js": entry(attach), "view.js": register, "labels.js": 't("a")' });
  const file = join(root, "labels.js");
  const open = fs.openSync;
  let reads = 0;
  const stub = t.mock.method(fs, "openSync", (path, ...args) => {
    if (path === file) reads++;
    return open(path, ...args);
  });
  try {
    syncBuiltinESMExports();
    for (const key of ["a", "b"]) {
      writeFileSync(file, 't("' + key + '")');
      reads = 0;
      const { stages } = await verify([root]);
      assert.equal(reads, 1);
      assert.deepEqual(stages.find((s) => s.id === "check").evidence, check(root));
      const inspection = stages.find((s) => s.id === "inspect").evidence;
      assert.deepEqual(inspection, inspectProject(root));
      assert.deepEqual(inspection.translations.map((call) => call.key), [key]);
    }
    writeFileSync(join(root, "dslyx.json"), "{");
    const { stages } = await verify([root]);
    assert.match(stages.find((s) => s.id === "check").error, /dslyx\.json/);
    assert.deepEqual(stages.find((s) => s.id === "inspect").evidence, inspectProject(root));
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
});

test("repeated translator calls keep lexical scope, routes and per-call arguments", (t) => {
  const root = project(t, {
    "client.ts": [
      'import {tr} from "./barrel.ts";',
      'tr("title", {who: "A"});',
      '{ const tr = locale.bind("other"); tr("note"); }',
      'function unrelated(tr) { tr("ignored"); }',
      'tr("title");',
    ].join("\n"),
    "barrel.ts": 'export {tr} from "./locale.ts";',
    "locale.ts": input,
    "words.js": words,
  });
  const calls = inspectProject(root).translations;
  assert.deepEqual(calls.map((c) => [c.line, c.namespace, c.key, c.via.map((s) => s.target)]), [
    [2, "menu", "title", ["barrel.ts", "locale.ts"]],
    [3, "other", "note", []],
    [5, "menu", "title", ["barrel.ts", "locale.ts"]],
  ]);
  assert.notEqual(calls[0].via, calls[2].via);
  assert.notEqual(calls[0].binding, calls[2].binding);
  const missing = check(root).diagnostics.filter((d) => d.code === "missing-argument");
  assert.deepEqual(missing.map((d) => [d.file, d.line]), [["client.ts", 5]]);
});
