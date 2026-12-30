import { createGenerator } from "dslyx/generate";
import { test } from "node:test";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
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
    const baseline = snapshot(dir);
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
      baseline.filter(([p]) => p !== join(dir, entry)),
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
  const script = "scripts/build-client.mjs";
  put(dir, script, get(dir, script) + "\nconst broken = ;");
  assert.doesNotMatch(generate(dir).next.join("\n"), /moduleNames/);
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

const connect = { connect: true };
const removeConnection = { ...connect, rollback: true };
async function connectionProject(t) {
  const dir = project(t);
  rmSync(join(dir, "package.json"));
  await scaffold("create", dir, "settings", true);
  put(dir, "surfaces/tools/sidebar.tsx", page());
  put(dir, "surfaces/tools/main.tsx", view);
  return dir;
}

test("reviewed connection preserves directives, comments, CRLF and exact original bytes", async (t) => {
  const dir = await connectionProject(t);
  const source = get(dir, "client.mjs")
    .replace("import", '"use strict";\n// client header\nimport')
    .replace("mount(ctx", '"use strict";\n        // keep this mount\n        mount(ctx')
    .replaceAll("\n", "\r\n");
  put(dir, "client.mjs", source);
  const before = snapshot(dir);
  const preview = generate(dir, connect);
  assert.deepEqual(snapshot(dir), before);
  assert.equal(preview.patches.length, 2);
  assert.match(preview.token, /^[a-f0-9]{64}$/);
  assert.throws(() => generate(dir, { ...connect, write: true }), /--apply/);
  assert.throws(() => generate(dir, { apply: preview.token }), /--connect/);
  assert.deepEqual(snapshot(dir), before);
  assert.equal(generate(dir, { ...connect, apply: preview.token }).written, 7);
  const text = get(dir, "client.mjs");
  assert.match(text, /^"use strict";\r\n\/\/ client header\r\nimport \{ mountSurfaces/);
  assert.match(
    text,
    /"use strict";\r\n        mountSurfaces\(ctx, React\);\r\n        \/\/ keep this mount/,
  );
  assert.equal(inspectProject(dir).registrations.filter((r) => r.id === "tools").length, 2);
  assert.equal(JSON.parse(get(dir, "package.json")).dslyx.surfaces, true);
  const linked = snapshot(dir);
  const again = generate(dir, connect);
  assert.equal(again.token, null);
  assert.deepEqual(again.patches, []);
  assert.throws(() => generate(dir, rollback), /--connect --rollback/);
  assert.deepEqual(snapshot(dir), linked);
  const removal = generate(dir, removeConnection);
  assert.equal(removal.patches.length, 2);
  assert.deepEqual(snapshot(dir), linked);
  generate(dir, { ...removeConnection, apply: removal.token });
  assert.deepEqual(snapshot(dir), before);
});

test("source edits invalidate approval before connection and prevent destructive removal", async (t) => {
  const dir = await connectionProject(t);
  for (const file of ["client.mjs", "package.json", "build.mjs", "surfaces/tools/main.tsx"]) {
    const plan = generate(dir, connect);
    const saved = get(dir, file);
    put(dir, file, saved + "\n");
    const edited = snapshot(dir);
    assert.throws(() => generate(dir, { ...connect, apply: plan.token }), /changed/);
    assert.deepEqual(snapshot(dir), edited);
    put(dir, file, saved);
  }
  generate(dir, { ...connect, apply: generate(dir, connect).token });
  const removal = generate(dir, removeConnection);
  put(dir, "client.mjs", get(dir, "client.mjs") + "// user edit\n");
  const edited = snapshot(dir);
  assert.throws(() => generate(dir, { ...removeConnection, apply: removal.token }), /changed/);
  assert.deepEqual(snapshot(dir), edited);
});

test("ambiguous entries, conditional registration, shadowing and unsupported builds get no patch", async (t) => {
  const dir = await connectionProject(t);
  const initial = get(dir, "client.mjs");
  const reject = () => {
    const before = snapshot(dir);
    const plan = generate(dir, connect);
    assert.equal(plan.blocked, true);
    assert.deepEqual(plan.patches, []);
    assert.equal(plan.token, undefined);
    assert.deepEqual(snapshot(dir), before);
  };
  put(dir, "client.js", "export function apply(ctx){}");
  reject();
  rmSync(join(dir, "client.js"));
  put(dir, "client.mjs", initial.replace("mount(ctx", "if (enabled) mount(ctx"));
  reject();
  put(dir, "client.mjs", initial.replace("mount(ctx", "const mountSurfaces = custom; mount(ctx"));
  reject();
  put(dir, "client.mjs", initial.replace("const React", "const mountSurfaces = 0; const React"));
  reject();
  put(
    dir,
    "client.mjs",
    'import UI from "react";\n' + initial.replace("const React", "const UI = {}; const React"),
  );
  reject();
  put(dir, "client.mjs", initial);
  const build = get(dir, "build.mjs");
  put(dir, "build.mjs", build + "\nconst broken = ;");
  reject();
  put(dir, "build.mjs", build.replace("bundle: true", "bundle: false"));
  reject();
});

test("only missing manifest members are inserted, including settings injection", async (t) => {
  const dir = await connectionProject(t);
  const pkg = JSON.parse(get(dir, "package.json"));
  pkg.dslyx = { custom: true };
  pkg.dsh.client.inject = ["custom"];
  put(dir, "package.json", JSON.stringify(pkg));
  put(dir, "surfaces/tools/settings.tsx", page('namespace:"prefs"'));
  const before = snapshot(dir);
  generate(dir, { ...connect, apply: generate(dir, connect).token });
  const actual = JSON.parse(get(dir, "package.json"));
  assert.deepEqual(actual.dslyx, { custom: true, surfaces: true });
  assert.deepEqual(actual.dsh.client.inject, ["custom", "@deepseek-ai/dsh-client-ui-settings"]);
  generate(dir, { ...removeConnection, apply: generate(dir, removeConnection).token });
  assert.deepEqual(snapshot(dir), before);
});

test("connection reverses two missing root members at one insertion point", async (t) => {
  const dir = await connectionProject(t);
  const pkg = JSON.parse(get(dir, "package.json"));
  delete pkg.dsh;
  put(dir, "package.json", JSON.stringify(pkg));
  put(dir, "surfaces/tools/settings.tsx", page('namespace:"prefs"'));
  const before = snapshot(dir);
  generate(dir, { ...connect, apply: generate(dir, connect).token });
  const actual = JSON.parse(get(dir, "package.json"));
  assert.deepEqual(actual.dsh.client.inject, ["@deepseek-ai/dsh-client-ui-settings"]);
  assert.equal(actual.dslyx.surfaces, true);
  generate(dir, { ...removeConnection, apply: generate(dir, removeConnection).token });
  assert.deepEqual(snapshot(dir), before);
});

test("incremental generation matches clean output across topology, edits, and ownership changes", (t) => {
  const dir = project(t);
  const session = createGenerator(dir);
  const check = () => {
    const plain = generate(dir);
    assert.deepEqual(session.run(), plain);
    assert.deepEqual(session.run(write), {
      ...plain,
      written: plain.changes.filter((c) => ["create", "replace"].includes(c.status)).length,
    });
    assert.equal(generate(dir, write).written, 0);
    assert.equal(session.run(write).written, 0);
  };
  check();
  put(dir, "surfaces/foo/sidebar.tsx", page());
  assert.throws(() => session.run(write), /both/);
  put(dir, "surfaces/foo/main.tsx", view);
  check();
  put(dir, "surfaces/foo/sidebar.tsx", page('label:"one"'));
  check();
  put(dir, "surfaces/foo/sidebar.tsx", page('label:"two"'));
  check();
  renameSync(join(dir, "surfaces/foo"), join(dir, "surfaces/bar"));
  check();
  assert.ok(session.watch().watchDirs.includes(join(dir, "surfaces/bar")));
  assert.ok(!session.watch().watchDirs.includes(join(dir, "surfaces/foo")));
  const file = "dslyx/surfaces.mjs";
  const clean = get(dir, file);
  put(dir, file, clean + "// changed");
  assert.equal(session.run(write).blocked, true);
  assert.equal(get(dir, file), clean + "// changed");
  put(dir, file, clean);
  const ownership = ".dslyx/surfaces.json";
  const original = get(dir, ownership);
  const bad = JSON.parse(original);
  bad.files[file] = "0".repeat(64);
  put(dir, ownership, JSON.stringify(bad));
  assert.equal(session.run(write).blocked, true);
  put(dir, ownership, original);
  rmSync(join(dir, "surfaces"), { recursive: true });
  check();
  assert.deepEqual(session.run().surfaces, []);
});

test("warm graph rechecks unresolved imports, collisions and same-size source changes", (t) => {
  const dir = project(t);
  put(
    dir,
    "client.mjs",
    'import {attach} from "./helper"; export function apply(ctx){attach(ctx)}',
  );
  put(dir, "surfaces/demo/composer.tsx", page());
  const session = createGenerator(dir);
  session.run(write);
  assert.ok(session.watch().watchFiles.includes(join(dir, "helper.js")));
  const add = (id) =>
    put(
      dir,
      "helper.js",
      'export function attach(ctx){ctx.slots.register({name:"conversation.input.right",id:"' +
        id +
        '"},View)}',
    );
  add("demo");
  assert.throws(() => session.run(write), /Duplicate slot/);
  add("safe");
  assert.deepEqual(session.run(), generate(dir));
  add("demo");
  assert.throws(() => session.run(write), /Duplicate slot/);
  rmSync(join(dir, "helper.js"));
  assert.deepEqual(session.run(), generate(dir));
  put(dir, "client.js", "export function apply(ctx){}");
  assert.equal(session.run().entry, null);
  put(dir, "package.json", '{"dslyx":{"surfaces":false}}');
  assert.throws(() => session.run(write), /Opt in/);
});

test("mount-only bundles omit unused slots and catalog data while preserving the host lifecycle", async (t) => {
  const dir = project(t);
  for (const id of ["first", "second"]) {
    put(dir, "surfaces/" + id + "/sidebar.tsx", page('label:"' + id + ' label",order:0'));
    put(dir, "surfaces/" + id + "/main.tsx", view);
  }
  const plan = generate(dir, write);
  put(dir, "addon.mjs", 'export { mountSurfaces as mount } from "./dslyx/surfaces.mjs";');
  const bundle = (entry) =>
    buildSync({
      absWorkingDir: dir,
      entryPoints: [entry],
      bundle: true,
      format: "esm",
      platform: "browser",
      write: false,
      minify: true,
      metafile: true,
    });
  const load = (result) =>
    import(
      "data:text/javascript;base64," +
        Buffer.from(result.outputFiles[0].contents).toString("base64")
    );
  const full = await load(bundle("dslyx/surfaces.mjs"));
  assert.deepEqual(full.surfaces, plan.surfaces);
  assert.equal(typeof full.mountSurfaces, "function");
  const result = bundle("addon.mjs");
  assert.doesNotMatch(
    result.outputFiles[0].text,
    /settings\.section|conversation\.input\.right|sidebar\.tsx/,
  );
  assert.equal(
    Object.hasOwn(Object.values(result.metafile.outputs)[0].inputs, "dslyx/surface-host.mjs"),
    false,
  );
  const { mount } = await load(result);
  const active = new Map(),
    injections = [];
  const ctx = {
    slots: {
      inject(name, setup) {
        injections.push({ name, setup });
      },
      register(metadata, component) {
        const key = metadata.name + ":" + (metadata.key ?? metadata.id);
        assert.ok(!active.has(key));
        active.set(key, { metadata, component });
        return () => assert.ok(active.delete(key));
      },
    },
  };
  const React = { createElement: (type, props) => ({ type, props }) };
  mount(ctx, React);
  assert.equal(active.size, 0);
  assert.deepEqual(
    injections.map((i) => i.name),
    plan.surfaces.map((r) => r.slot),
  );
  for (let pass = 0; pass < 2; pass++) {
    const releases = injections.map((i) => i.setup());
    assert.equal(active.size, 4);
    for (const { slot, id, kind, label } of plan.surfaces) {
      const { metadata, component } = active.get(slot + ":" + id);
      if (kind === "main") assert.deepEqual(metadata, { name: "main", key: id });
      else {
        assert.equal(metadata.label(), label);
        assert.equal(metadata.order, 0);
      }
      assert.deepEqual(component({ id: "other", ctx: null, React: null, size: 16 }).props, {
        ctx,
        React,
        id,
        size: 16,
      });
    }
    for (const release of releases.reverse()) release();
    assert.equal(active.size, 0);
  }
});

test("generated registrations stay traceable across the per-function analysis limit", (t) => {
  const dir = project(t);
  put(
    dir,
    "client.mjs",
    'import {mountSurfaces} from "./dslyx/surfaces.mjs";export const inject=["slots"];export function apply(ctx){mountSurfaces(ctx,React)}',
  );
  for (let i = 0; i < 254; i++) put(dir, "surfaces/item" + i + "/composer.tsx", page());
  put(dir, "surfaces/tools/sidebar.tsx", page('id:"paired"'));
  put(dir, "surfaces/tools/main.tsx", view);
  const full = generate(dir, write);
  assert.equal(full.surfaces.length, 256);
  assert.doesNotMatch(get(dir, "dslyx/surfaces.mjs"), /function mountGroup/);
  const inspected = inspectProject(dir);
  assert.deepEqual(
    inspected.registrations.map((r) => [r.slot, r.id]),
    full.surfaces.map((r) => [r.slot, r.id]),
  );
  assert.ok(!inspected.unresolved.some((r) => r.reason === "analysis-limit"));

  put(dir, "surfaces/item254/composer.tsx", page());
  const plan = generate(dir, write);
  assert.equal(plan.surfaces.length, 257);
  const result = inspectProject(dir);
  assert.deepEqual(
    result.registrations.map((r) => [r.slot, r.id]),
    plan.surfaces.map((r) => [r.slot, r.id]),
  );
  assert.ok(!result.unresolved.some((r) => r.reason === "analysis-limit"));
  const code = buildSync({
    entryPoints: [join(dir, "dslyx/surfaces.mjs")],
    bundle: true,
    format: "esm",
    write: false,
  }).outputFiles[0].text;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64")).then(
    ({ mountSurfaces }) => {
      const seen = [];
      mountSurfaces(
        {
          slots: {
            inject: (_, fn) => fn(),
            register: (spec) => seen.push([spec.name, spec.key ?? spec.id]),
          },
        },
        {},
      );
      assert.deepEqual(
        seen,
        plan.surfaces.map((r) => [r.slot, r.id]),
      );
    },
  );
});

test("reviewed connection extends a named React import and rolls it back intact", async (t) => {
  const dir = await connectionProject(t);
  const source =
    'import /* keep */ {useId} from "react";\nexport const inject=["slots"];\nexport function apply(ctx) {}';
  put(dir, "client.mjs", source);
  const plan = generate(dir, connect);
  assert.ok(plan.token);
  generate(dir, { ...connect, apply: plan.token });
  const text = get(dir, "client.mjs");
  assert.match(text, /import \/\* keep \*\/ React, \{useId\} from "react"/);
  assert.equal(text.match(/from "react"/g).length, 1);
  generate(dir, { ...removeConnection, apply: generate(dir, removeConnection).token });
  assert.equal(get(dir, "client.mjs"), source);
});

test("an existing receipt cannot authorize regeneration under an unsupported build", async (t) => {
  const dir = await connectionProject(t);
  generate(dir, { ...connect, apply: generate(dir, connect).token });
  put(dir, "build.mjs", get(dir, "build.mjs").replace("bundle: true", "bundle: false"));
  put(dir, "surfaces/tools/composer.tsx", page());
  const before = snapshot(dir);
  const plan = generate(dir, connect);
  assert.equal(plan.blocked, true);
  assert.equal(plan.token, undefined);
  assert.deepEqual(snapshot(dir), before);
  assert.ok(generate(dir, removeConnection).token);
});

test("adding settings after a managed connection cannot silently skip required injection", async (t) => {
  const dir = await connectionProject(t);
  const pkg = JSON.parse(get(dir, "package.json"));
  pkg.dsh.client.inject = ["@deepseek-ai/dsh-client-ui-slots"];
  put(dir, "package.json", JSON.stringify(pkg));
  generate(dir, { ...connect, apply: generate(dir, connect).token });
  put(dir, "surfaces/tools/settings.tsx", page('namespace:"prefs"'));
  const before = snapshot(dir);
  const plan = generate(dir, connect);
  assert.equal(plan.blocked, true);
  assert.match(plan.next.join(" "), /dsh.client.inject/);
  assert.deepEqual(snapshot(dir), before);
  generate(dir, { ...removeConnection, apply: generate(dir, removeConnection).token });
  const updated = generate(dir, connect);
  assert.match(updated.patches.join(" "), /dsh-client-ui-settings/);
});

for (const failWrite of [true, false]) {
  test("cleanup failure after " + (failWrite ? "rollback" : "commit") + " retains outcome", (t) => {
    const dir = project(t);
    put(dir, "surfaces/tools/composer.tsx", page());
    const before = snapshot(dir);
    const writeError = Error("disk full");
    const cleanupError = Error("directory busy");
    const remove = fs.rmdirSync;
    const cleanup = t.mock.method(fs, "rmdirSync", (path) => {
      if (path.startsWith(join(dir, ".dslyx-generate-"))) throw cleanupError;
      return remove(path);
    });
    const writer = failWrite && t.mock.method(fs, "writeFileSync", () => {
      throw writeError;
    });
    try {
      syncBuiltinESMExports();
      assert.throws(() => generate(dir, write), (error) => {
        assert.match(error.message, /Cleanup failed at .*\.dslyx-generate-.*directory busy/);
        if (failWrite) {
          assert.ok(error instanceof AggregateError);
          assert.equal(error.cause, writeError);
          assert.deepEqual(error.errors, [writeError, cleanupError]);
          assert.match(error.message, /disk full/);
          assert.doesNotMatch(error.message, /files committed/);
        } else {
          assert.equal(error.cause, cleanupError);
          assert.match(error.message, /Generated files committed/);
        }
        return true;
      });
    } finally {
      if (writer) writer.mock.restore();
      cleanup.mock.restore();
      syncBuiltinESMExports();
    }
    if (failWrite) assert.deepEqual(snapshot(dir), before);
    else assert.ok(existsSync(join(dir, "dslyx/surfaces.mjs")));
    assert.equal(generate(dir, write).written, failWrite ? 4 : 0);
  });
}

test("a partial connection receipt rolls back both source edits and permits the same approval", async (t) => {
  const dir = await connectionProject(t);
  const before = snapshot(dir);
  const { token } = generate(dir, connect);
  const apply = { ...connect, apply: token };
  const original = fs.writeFileSync;
  const failure = Error("disk full while writing connection receipt");
  const writer = t.mock.method(fs, "writeFileSync", (fd, data, options) => {
    if (typeof fd === "number" && existsSync(join(dir, ".dslyx/connection.json"))) {
      assert.match(get(dir, "client.mjs"), /mountSurfaces\(ctx, React\)/);
      assert.equal(JSON.parse(get(dir, "package.json")).dslyx.surfaces, true);
      original(fd, data.slice(0, 8), options);
      throw failure;
    }
    return original(fd, data, options);
  });
  try {
    syncBuiltinESMExports();
    assert.throws(() => generate(dir, apply), (error) => error === failure);
  } finally {
    writer.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(snapshot(dir), before);
  assert.ok(!readdirSync(dir).some((name) => name.startsWith(".dslyx-generate-")));
  assert.equal(generate(dir, connect).token, token);
  assert.equal(generate(dir, apply).written, 7);
  assert.equal(generate(dir, connect).token, null);
  assert.equal(inspectProject(dir).registrations.filter((r) => r.id === "tools").length, 2);
  const removal = generate(dir, removeConnection);
  generate(dir, { ...removeConnection, apply: removal.token });
  assert.deepEqual(snapshot(dir), before);
});
