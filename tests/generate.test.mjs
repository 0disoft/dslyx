import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  rmSync,
  existsSync,
  symlinkSync,
  cpSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { buildSync } from "esbuild";
import { generate } from "../src/generate.mjs";
import { inspectProject } from "../src/inspect.mjs";
import { scaffold } from "../src/scaffold.mjs";
const view =
  "export default function View({React,id,namespace}){return <span>{namespace??id}</span>}";
const page = (props = "") => "export const meta={" + props + "};" + view;
const write = { write: true };
const rollback = { ...write, rollback: true };
const get = (dir, file) => readFileSync(join(dir, file), "utf8");
function put(dir, file, text) {
  const path = join(dir, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const pkg = JSON.stringify({ name: "dsh-test", type: "module", dslyx: { surfaces: true } });
function project(t) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-generation-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const dir = join(root, "dsh-test");
  put(dir, "package.json", pkg);
  return dir;
}
function snapshot(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => [join(e.parentPath, e.name), readFileSync(join(e.parentPath, e.name))]);
}
for (const format of ["fresh", "esm", "kit"]) {
  test(format + " add, wire, rename, remove and roll back", async (t) => {
    const dir = project(t);
    const kit = format === "kit";
    const entry = kit ? "src/client/index.tsx" : "client.mjs";
    if (format === "fresh") {
      rmSync(dir, { recursive: true });
      await scaffold("create", dir, "settings", true);
    } else if (kit) cpSync("node_modules/create-dsh-kit/template", dir, { recursive: true });
    else
      put(
        dir,
        entry,
        'import * as React from "react";export const inject=["slots"];export function apply(ctx){}',
      );
    const manifest = JSON.parse(get(dir, "package.json"));
    put(dir, "package.json", JSON.stringify({ ...manifest, dslyx: { surfaces: true } }));
    const original = get(dir, entry);
    for (const [k, text] of Object.entries({
      settings: page('id:"prefs",namespace:"stable",label:"내 설정",order:0'),
      sidebar: page(),
      main: view,
      composer: page(),
    }))
      put(dir, "surfaces/tools/" + k + ".tsx", text);
    const before = snapshot(dir);
    const plan = generate(dir);
    assert.equal(plan.entry, entry);
    assert.deepEqual(snapshot(dir), before);
    assert.equal(generate(dir, write).written, 4);
    assert.equal(get(dir, entry), original);
    const client =
      plan.next[1] +
      "\n" +
      (kit ? 'import * as React from "react";\n' : "") +
      original.replace(/(apply\(ctx[^)]*\)[^{]*\{)/, "$1\n mountSurfaces(ctx, React);\n");
    put(dir, entry, client);
    const result = inspectProject(dir);
    assert.deepEqual(
      result.registrations
        .filter((r) => r.file === "dslyx/surfaces.mjs")
        .map((r) => [r.slot, r.id]),
      [
        ["settings.section", "prefs"],
        ["sidebar.panellist", "tools"],
        ["main", "tools"],
        ["conversation.input.right", "tools"],
      ],
    );
    assert.equal(generate(dir, write).written, 0);
    renameSync(join(dir, "surfaces/tools"), join(dir, "surfaces/archive"));
    const next = generate(dir, write);
    assert.equal(next.surfaces[0].namespace, "stable");
    assert.equal(next.surfaces[1].id, "archive");
    assert.doesNotMatch(get(dir, "dslyx/surfaces.mjs"), /tools/);
    rmSync(join(dir, "surfaces/archive"), { recursive: true });
    assert.deepEqual(generate(dir, write).surfaces, []);
    assert.doesNotMatch(get(dir, "dslyx/surfaces.d.mts"), /archive/);
    assert.equal(generate(dir, rollback).written, 4);
    assert.equal(generate(dir, rollback).written, 0);
    assert.equal(get(dir, entry), client);
    assert.deepEqual(
      snapshot(dir).filter(([p]) => p !== join(dir, entry)),
      before.filter(([p]) => p !== join(dir, entry) && !p.includes("/surfaces/")),
    );
  });
}
test("actual bundle uses supplied React, metadata, namespace and host slot props", async (t) => {
  const dir = project(t);
  put(dir, "surfaces/demo/settings.tsx", page('namespace:"stable",label:"메뉴",order:0'));
  generate(dir, write);
  const bundle = buildSync({
    entryPoints: [join(dir, "dslyx/surfaces.mjs")],
    bundle: true,
    write: false,
    format: "esm",
  }).outputFiles[0].text;
  const { mountSurfaces } = await import(
    "data:text/javascript;base64," + Buffer.from(bundle).toString("base64")
  );
  const React = { createElement: (type, props, ...children) => ({ type, props, children }) };
  let rendered;
  const ctx = {
    slots: {
      inject: (name, fn) => fn(),
      register(opts, Component) {
        assert.deepEqual([opts.id, opts.label(), opts.order], ["demo", "메뉴", 0]);
        rendered = Component({ id: "wrong", size: 20 });
      },
    },
  };
  mountSurfaces(ctx, React);
  assert.deepEqual(rendered.props, { React, ctx, id: "demo", namespace: "stable", size: 20 });
  assert.deepEqual(rendered.type(rendered.props).children, ["stable"]);
});
for (const [name, file, source, re] of [
  ["missing sidebar", "main", view, /both/],
  ["missing main", "sidebar", page(), /both/],
  ["missing namespace", "settings", page(), /namespace/],
  ["dynamic metadata", "composer", page("id:compute()"), /static/],
  ["bad component", "composer", "export const meta={}; export default 2", /default function/],
  ["unknown option", "settings", page('namespace:"n",storage:"x"'), /unsupported/],
  ["duplicate slot", "composer", page('id:"existing"'), /Duplicate slot/],
  ["existing registration", "composer", page('id:"manual"'), /Duplicate slot/],
]) {
  test(name + " blocks all writes", (t) => {
    const dir = project(t);
    put(
      dir,
      "client.mjs",
      'export function apply(ctx){ctx.slots.register({name:"conversation.input.right",id:"manual"},View)}',
    );
    put(dir, "surfaces/existing/composer.tsx", page());
    put(dir, "surfaces/broken/" + file + ".tsx", source);
    const before = snapshot(dir);
    assert.throws(() => generate(dir, write), re);
    assert.deepEqual(snapshot(dir), before);
  });
}
test("opt-in and regular files required, no module execution", (t) => {
  const dir = project(t);
  put(dir, "package.json", "{}");
  assert.throws(() => generate(dir, write), /Opt in/);
  put(dir, "package.json", pkg);
  put(dir, "surfaces/tools/composer.tsx", 'throw Error("executed");' + page());
  generate(dir, write);
  symlinkSync(dir, join(dir, "surfaces/link"), "dir");
  assert.throws(() => generate(dir, write), /Unsafe/);
  put(dir, "package.json", "{}");
  assert.equal(generate(dir, rollback).written, 4);
  assert.ok(existsSync(join(dir, "surfaces/tools/composer.tsx")));
});
for (const owned of [true, false])
  test((owned ? "edited" : "untracked") + " output blocks replacement and rollback", (t) => {
    const dir = project(t);
    if (owned) generate(dir, write);
    put(dir, "dslyx/surfaces.d.mts", "user file");
    put(dir, "surfaces/new/composer.tsx", page());
    const before = snapshot(dir);
    for (const opts of [write, rollback]) {
      const r = generate(dir, opts);
      assert.ok(r.blocked);
      assert.equal(r.written, 0);
      assert.deepEqual(snapshot(dir), before);
    }
  });

test("duplicate calls to generated mount block regeneration", (t) => {
  const dir = project(t);
  put(dir, "surfaces/demo/composer.tsx", page());
  generate(dir, write);
  put(
    dir,
    "client.mjs",
    'import {mountSurfaces} from "./dslyx/surfaces.mjs";export function apply(ctx){mountSurfaces(ctx,React);mountSurfaces(ctx,React)}',
  );
  put(dir, "surfaces/demo/composer.tsx", page("order:1"));
  const before = snapshot(dir);
  assert.throws(() => generate(dir, write), /Call mountSurfaces only once/);
  assert.deepEqual(snapshot(dir), before);
});

test("ownership records cannot redirect rollback to another file", (t) => {
  const dir = project(t);
  generate(dir, write);
  const path = ".dslyx/surfaces.json";
  const data = JSON.parse(get(dir, path));
  data.files["package.json"] = data.files["dslyx/surfaces.mjs"];
  delete data.files["dslyx/surfaces.mjs"];
  put(dir, path, JSON.stringify(data));
  const before = snapshot(dir);
  assert.throws(() => generate(dir, rollback), /Invalid surface ownership/);
  assert.deepEqual(snapshot(dir), before);
});

test("guidance uses the apply module, context and existing runtime across re-exports", (t) => {
  const dir = project(t);
  put(dir, "client.mjs", 'export {apply,inject} from "./views/setup.mjs"');
  put(
    dir,
    "views/setup.mjs",
    'import UI from "react";\nexport const inject=["slots"];\nexport function apply(host){}',
  );
  const next = generate(dir).next;
  assert.match(next[0], /views\/setup.mjs:3/);
  assert.equal(next[1], 'import { mountSurfaces } from "../dslyx/surfaces.mjs";');
  assert.match(next.join("\n"), /mountSurfaces\(host, UI\)/);
  assert.doesNotMatch(next.join("\n"), /require\(|from "react"/);
});
test("named React imports get one replacement and existing mount aliases are retained", (t) => {
  const dir = project(t);
  const entry = "src/client/index.tsx";
  put(
    dir,
    entry,
    'import {useId, type ComponentType} from "react";\nexport function apply(ctx: Context) {}',
  );
  const plan = generate(dir);
  assert.equal(plan.next[1], 'import { mountSurfaces } from "../../dslyx/surfaces.mjs";');
  assert.match(
    plan.next[2],
    /index.tsx:1.*import React, \{useId, type ComponentType\} from "react"/,
  );
  const linked =
    'import * as UI from "react";import {mountSurfaces as attach} from "../../dslyx/surfaces.mjs";';
  put(dir, entry, linked + "export function apply(ctx: Context) {}");
  const guide = generate(dir).next.join("\n");
  assert.match(guide, /attach\(ctx, UI\)/);
  assert.doesNotMatch(guide, /import \{|require\(|from "react"/);
  put(dir, entry, linked + "export function apply(ctx: Context) {attach(ctx,UI)}");
  assert.match(generate(dir).next.join("\n"), /Existing attach call/);
});
test("unbundled factory clients receive bundling steps instead of ESM imports", (t) => {
  const dir = project(t);
  for (const declaration of [
    'const R = require("react");',
    'const {createElement:h}=require("react");',
  ]) {
    put(
      dir,
      "client.js",
      "window.__ModuleLoader__.load({factory(require){" +
        declaration +
        'return {inject:["slots"],apply(ctx){}}}})',
    );
    const before = snapshot(dir);
    const guide = generate(dir).next.join("\n");
    assert.match(guide, /Bundle dslyx\/surfaces.mjs/);
    assert.match(guide, declaration.startsWith("const R") ? /binding R\./ : /before destructuring/);
    assert.doesNotMatch(guide, /import \{|from "react"|require\(/);
    assert.deepEqual(snapshot(dir), before);
  }
});
test("explicit client module lists require a separate bundle step even after wiring", (t) => {
  const dir = project(t);
  put(
    dir,
    "package.json",
    JSON.stringify({
      ...JSON.parse(pkg),
      scripts: { build: "tsc && node scripts/build-client.mjs" },
    }),
  );
  put(
    dir,
    "scripts/build-client.mjs",
    'throw Error("do not execute");\nconst moduleNames=["index"];moduleNames.map(load);',
  );
  put(
    dir,
    "src/client/index.ts",
    'import * as React from "react";const plugin={apply(ctx:Host){}};export default plugin;',
  );
  const before = snapshot(dir);
  const guide = generate(dir).next.join("\n");
  assert.match(guide, /scripts\/build-client.mjs:2 \(moduleNames\).*TSX/);
  assert.doesNotMatch(guide, /from "react"|require\(/);
  assert.deepEqual(snapshot(dir), before);
  put(
    dir,
    "src/client/index.ts",
    'import {mountSurfaces} from "../../dslyx/surfaces.mjs";import * as React from "react";export function apply(ctx:Host){mountSurfaces(ctx,React)}',
  );
  assert.match(generate(dir).next.join("\n"), /moduleNames/);
});
test("ambiguous entries, invalid syntax, shadowed names and dynamic contexts get manual review", (t) => {
  const dir = project(t);
  for (const text of [
    "export function apply({slots}){}",
    "export function apply(ctx){",
    'import React from "react";export function apply(ctx){const React=other;}',
    "export const apply=getApply();",
  ]) {
    put(dir, "client.mjs", text);
    const guide = generate(dir).next.join("\n");
    assert.match(guide, /Review manually.*\nCheck client.mjs/);
    assert.doesNotMatch(guide, /import \{|mountSurfaces\(|require\(/);
  }
  put(dir, "client.js", "export function apply(ctx){}");
  assert.match(generate(dir).next.join("\n"), /client.mjs, client.js/);
});
