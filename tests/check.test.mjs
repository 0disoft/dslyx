import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { missingTitle } from "../scripts/control.mjs";
import { check } from "../src/check.mjs";

function project(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), typeof value === "string" ? value : JSON.stringify(value));
  }
  return root;
}
function cli(root, ...flags) {
  return spawnSync(process.execPath, [resolve("bin/dslyx.mjs"), "check", root, ...flags], {
    encoding: "utf8",
  });
}
function snapshot(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true }).map((entry) => {
    const path = join(entry.parentPath, entry.name);
    return [path, entry.isFile() && readFileSync(path)];
  });
}

test("0.1.4 generated controls are checked at the TSX call without writing the project", (t) => {
  const root = project(t);
  execFileSync(
    process.execPath,
    [resolve("node_modules/create-dsh-kit/index.mjs"), "dsh-fixture", "--author", "dslyx", "--yes"],
    { cwd: root },
  );
  const dir = join(root, "dsh-fixture");
  const normal = snapshot(dir);
  const success = cli(dir, "--json");
  assert.equal(success.status, 0, success.stdout);
  assert.deepEqual(JSON.parse(success.stdout), {
    errors: 0,
    warnings: 0,
    calls: 3,
    allowed: 0,
    diagnostics: [],
  });
  assert.deepEqual(snapshot(dir), normal);
  const path = join(dir, "src/client/index.tsx");
  const source = missingTitle(readFileSync(path, "utf8"));
  writeFileSync(path, source);
  const negative = snapshot(dir);
  const result = cli(dir, "--json");
  assert.equal(result.status, 1);
  const { diagnostics } = JSON.parse(result.stdout);
  assert.deepEqual(
    diagnostics.map((d) => d.locale),
    ["en", "zh"],
  );
  for (const d of diagnostics) {
    assert.equal(d.file, "src/client/index.tsx");
    assert.equal(d.code, "missing-key");
    assert.equal(d.key, "missing.title");
    assert.ok(
      source
        .split("\n")
        [d.line - 1].slice(d.column - 1)
        .startsWith('t("missing.title")'),
    );
    assert.match(d.fix, /missing.title/);
  }
  const text = cli(dir);
  assert.equal(text.status, 1);
  assert.ok(text.stdout.includes("src/client/index.tsx:" + diagnostics[0].line));
  assert.match(text.stdout, /missing.title/);
  assert.deepEqual(snapshot(dir), negative);
});

test("nested and flat dictionaries, literal aliases and both register overloads", (t) => {
  const dir = project(t, {
    "src/page.ts": `
      const key = 'menu.title' as const;
      const en = { menu: { title: "Hi {name}" } };
      ctx.locale!.register("view", { en });
      ctx.locale.register("view", "ko", { "menu.title": "안녕 {name}" });
      const tr = ctx.locale.bind("view");
      tr(key, { name: "test" }); ctx.locale.bind("view")("menu.title", {name});
      // t("ignored")
    `,
    "client.js": 't("menu.title").replace("{name}", "Ada")',
    "dist/output.js": 't("unrelated")',
    "node_modules/plugin/index.js": 't("unrelated")',
  });
  const result = check(dir);
  assert.equal(result.calls, 3);
  assert.deepEqual(result.diagnostics, []);
});

test("metadata cannot satisfy a UI call, and UI cannot supply missing metadata", (t) => {
  const dir = project(t, {
    "locale/en.json": { meta: { title: "X", description: "Desc" }, ui: { menu: { title: "Open" } } },
    "locale/ko.json": { meta: { title: "제목" }, ui: { "menu.title": "열기" } },
    "index.js": 't("meta.title"); t("menu.title")',
  });
  const { diagnostics } = check(dir);
  assert.deepEqual(diagnostics.map((d) => [d.key, d.locale]).sort(), [
    ["meta.description", "ko"],
    ["meta.title", "en"],
    ["meta.title", "ko"],
  ]);
});

test("fallback is explicit, transitive and cannot hide missing or empty keys", (t) => {
  const dir = project(t, {
    "a.ts": 'locale.register("demo", { en: { a: "A" }, ko: {} }); t("a")',
  });
  assert.equal(check(dir).errors, 1);
  writeFileSync(join(dir, "dslyx.json"), '{"fallback":{"ko":"ja","ja":"en"}}');
  assert.deepEqual(check(dir).diagnostics, []);
  writeFileSync(join(dir, "b.js"), 't("unknown")');
  assert.equal(check(dir).errors, 3);
  writeFileSync(join(dir, "b.js"), 'locale.register("demo","ko",{a:" "})');
  assert.equal(check(dir).errors, 1);
});

test("placeholder names, literal argument objects and dynamic arguments", (t) => {
  const dir = project(t, {
    "a.js": `locale.register("x",{en:{hi:"{name} {n}"},ko:{hi:"{n} {who}"}});
      t("hi",{name}); t("hi", values);
      t("hi").replace("{name}", name).replaceAll("{n}", n);`,
  });
  assert.deepEqual(
    check(dir).diagnostics.map((d) => d.code),
    ["placeholder-mismatch", "missing-argument", "unverified-arguments"],
  );
});

test("dynamic calls stay unverified unless explicitly allowed and parameter shadows const", (t) => {
  const dir = project(t, {
    "a.js": `const key="known"; locale.register("x",{en:{known:"Ok"}});
      t(key); t(model.key); function render(key) { t(key); }`,
    "dslyx.json": { allowDynamic: ["model.key"] },
  });
  const result = check(dir);
  assert.equal(result.errors, 0);
  assert.equal(result.allowed, 1);
  assert.deepEqual(
    result.diagnostics.map((d) => [d.code, d.key]),
    [["dynamic-key", "key"]],
  );
});

test("a spread or unresolved import does not prove a key is missing", (t) => {
  const dir = project(t, {
    "a.ts": 'import { base } from "./data"; locale.register("a",{en:{...base}}); t("key")',
  });
  const result = check(dir);
  assert.equal(result.errors, 0);
  assert.equal(result.warnings, 2);
});

test("a matching key in another namespace cannot mask a missing translation", (t) => {
  const dir = project(t, {
    "a.js": `locale.register("x",{en:{hello:"X"}}); locale.register("y",{en:{}});
      locale.bind("y")("hello"); t("hello");`,
  });
  assert.deepEqual(
    check(dir)
      .diagnostics.map((d) => d.code)
      .sort(),
    ["ambiguous-namespace", "missing-key"],
  );
});

test("invalid fallback, syntax and JSON fail closed without executing code", (t) => {
  const dir = project(t, { "dslyx.json": { fallback: { en: "ko", ko: "en" } } });
  const result = cli(dir, "--json");
  assert.equal(result.status, 2);
  assert.match(JSON.parse(result.stdout).error, /cycle/);
  assert.throws(() => check(project(t, { "locale/en.json": "{" })), /en.json/);
  assert.throws(() => check(project(t, { "bad.ts": "const =" })), /bad.ts/);
  assert.equal(check(project(t, { "a.js": 'throw Error("must not execute")' })).warnings, 1);
});

test("plain JSON dictionaries need no meta block and configured languages are checked", (t) => {
  const dir = project(t, {
    "locale/en.json": { menu: { title: "Hello" } },
    "dslyx.json": { locales: ["en", "ko"] },
    "page.jsx": 'const page = <p>{t("menu.title")}</p>',
  });
  const result = check(dir);
  assert.deepEqual(
    result.diagnostics.map((d) => [d.locale, d.key]),
    [["ko", "menu.title"]],
  );
});

test("metadata-only files do not turn unresolved registrations into missing UI keys", (t) => {
  const dir = project(t, {
    "locale/en.json": { meta: { title: "X", description: "Desc" } },
    "page.ts": 'import {dict} from "./dict"; ctx.locale!.register("x", dict); t("title")',
  });
  assert.equal(check(dir).errors, 0);
  assert.ok(check(dir).warnings > 0);
});

test("empty metadata requires both fields, and duplicate flattened keys are reported", (t) => {
  const root = project(t, {
    "locale/en.json": { meta: {}, ui: { a: { b: "B" }, "a.b": "duplicate" } },
  });
  assert.deepEqual(
    check(root)
      .diagnostics.map((d) => d.key)
      .sort(),
    ["a.b", "meta.description", "meta.title"],
  );
});

test("locale metadata cannot be used as a UI dictionary", (t) => {
  const root = project(t, {
    "locale/en.json": { meta: { title: "Title", description: "Demo" } },
    "client.js": 't("unresolved")',
  });
  const result = check(root);
  assert.equal(result.errors, 0);
  assert.ok(result.diagnostics.some((d) => d.code === "unresolved-dictionary"));
});

test("static t aliases report calls while dynamic aliases remain unverified", (t) => {
  const root = project(t, {
    "locale/en.json": { ui: { ok: "OK" } },
    "client.ts": 'const translate = t; translate("missing.title"); translate(dynamic)',
  });
  const result = check(root);
  assert.equal(result.calls, 2);
  assert.equal(result.errors, 1);
  assert.equal(result.warnings, 1);
});

test("invalid input names the file and source location", (t) => {
  const root = project(t, { "client.ts": "const good = true;\nconst x = ;" });
  assert.throws(() => check(root), /client.ts:2:\d+/);
});

test("bad project configuration identifies its source", (t) => {
  const dir = project(t, { "dslyx.json": "{" });
  assert.throws(() => check(dir), /dslyx\.json/);
});

test("an explicitly empty UI dictionary still reports confirmed missing keys", (t) => {
  for (const dictionary of [{}, { meta: { title: "Title", description: "Demo" }, ui: {} }]) {
    const dir = project(t, { "locale/en.json": dictionary, "client.js": 't("title")' });
    assert.equal(check(dir).errors, 1);
  }
});

test("an empty JSON UI locale participates alongside code registrations", (t) => {
  for (const dictionary of [{}, { ui: {} }]) {
    const dir = project(t, {
      "locale/ko.json": dictionary,
      "client.js": 'locale.register("view", { en: { title: "Title" } }); t("title")',
    });
    const result = cli(dir, "--json");
    assert.equal(result.status, 1);
    assert.deepEqual(
      JSON.parse(result.stdout).diagnostics.map((d) => [d.code, d.namespace, d.locale, d.key]),
      [["missing-key", "view", "ko", "title"]],
    );
    writeFileSync(join(dir, "dslyx.json"), '{"fallback":{"ko":"en"}}');
    assert.deepEqual(check(dir).diagnostics, []);
  }
});

test("catch and switch bindings do not hide outer translation keys", (t) => {
  const root = project(t, {
    "page.js": `locale.register("view", { en: { ok: "OK" } });
      const key = "missing";
      try {} catch (key) { t(key); }
      switch (mode) { case 1: const key = "ok"; t(key); }
      t(key);`,
  });
  const result = cli(root, "--json");
  assert.equal(result.status, 1);
  assert.deepEqual(
    JSON.parse(result.stdout).diagnostics.map((d) => [d.line, d.code, d.key]),
    [
      [3, "dynamic-key", "key"],
      [5, "missing-key", "missing"],
    ],
  );
});

test("nested var shadows a translation constant only inside its function", (t) => {
  const root = project(t, {
    "page.js": `locale.register("view", { en: { ok: "OK" } });
      const key = "ok";
      function render() {
        if (enabled) { var key = choose(); }
        t(key);
      }
      t(key);`,
  });
  const result = check(root);
  assert.equal(result.calls, 2);
  assert.deepEqual(
    result.diagnostics.map((d) => [d.line, d.code]),
    [[5, "dynamic-key"]],
  );
});

test("the CLI skips linked config and page files just like linked source entries", (t) => {
  const outside = project(t, { "invalid.json": "invalid JSON" });
  const root = project(t, { "app.js": 'locale.register("demo",{en:{ok:"OK"}}); t("ok")' });
  for (const name of ["dslyx.json", "dslyx.pages.json"]) {
    const link = join(root, name);
    if (process.platform === "win32") symlinkSync(outside, link, "junction");
    else symlinkSync(join(outside, "invalid.json"), link);
  }
  const result = cli(root, "--json");
  assert.equal(result.status, 0, result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.calls, 1);
  assert.deepEqual(report.diagnostics, []);
});

test("non-file config entries are rejected before reading", (t) => {
  for (const name of ["dslyx.json", "dslyx.pages.json"]) {
    const root = project(t);
    mkdirSync(join(root, name));
    assert.throws(() => check(root), /Expected a regular file/);
  }
});

test("a stale regular-file listing cannot authorize reading a link", (t) => {
  const outside = project(t, { "sample.js": "t('external')" });
  const root = project(t, { "sample.js": "t('local')" });
  const listing = readdirSync(root, { withFileTypes: true });
  const file = join(root, "sample.js");
  rmSync(file);
  if (process.platform === "win32") symlinkSync(outside, file, "junction");
  else symlinkSync(join(outside, "sample.js"), file);

  // A link already present at enumeration is skipped normally.
  assert.equal(check(root).calls, 0);
  const stub = t.mock.method(fs, "readdirSync", () => listing);
  try {
    syncBuiltinESMExports();
    assert.throws(() => check(root), /File changed during check: sample\.js/);
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
});

test("malformed project JSON never echoes input excerpts in CLI diagnostics", (t) => {
  const malformed = '{"name":DEMO_KEY_1234}';
  for (const file of ["dslyx.json", "dslyx.pages.json", "locale/en.json"]) {
    const result = cli(project(t, { [file]: malformed }), "--json");
    assert.equal(result.status, 2);
    assert.ok(JSON.parse(result.stdout).error.startsWith(file + ":"));
    assert.doesNotMatch(result.stdout + result.stderr, /DEMO_KEY/);
  }
  const root = project(t, { "package.json": malformed });
  const result = spawnSync(process.execPath, [resolve("bin/dslyx.mjs"), "verify", root, "--json"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(JSON.parse(result.stdout).stages[0].error, /^package\.json:.*Invalid JSON/);
  assert.doesNotMatch(result.stdout + result.stderr, /DEMO_KEY/);
});

test("fallback reuses English placeholders but reports each locale inheriting a mismatch", (t) => {
  const dir = project(t, {
    "dslyx.json": { fallback: { fr: "en", ja: "ko", es: "ja" } },
    "a.js": `locale.register("demo", {
      ko: { total: "{wrong}", plain: "{added}" },
      en: { total: "{n} {n}", plain: "Total" }
    }); t("total", { n: 1 });`,
  });
  const report = check(dir);
  assert.equal(report.errors, 6);
  assert.ok(report.diagnostics.every((d) => d.code === "placeholder-mismatch"));
  assert.deepEqual(report.diagnostics.map((d) => d.key + "/" + d.locale).sort(), [
    "plain/es", "plain/ja", "plain/ko", "total/es", "total/ja", "total/ko",
  ]);
});

test("check retains the read failure when closing the same file also fails", (t) => {
  const root = project(t, { "dslyx.json": {} });
  const readError = Error("read failed");
  const closeError = Error("close failed");
  const close = fs.closeSync, read = fs.readFileSync;
  let fd;
  const reader = t.mock.method(fs, "readFileSync", (file, ...args) => {
    if (typeof file !== "number") return read(file, ...args);
    fd = file;
    throw readError;
  });
  const closer = t.mock.method(fs, "closeSync", (file) => {
    close(file);
    if (file === fd) throw closeError;
  });
  try {
    syncBuiltinESMExports();
    assert.throws(() => check(root), (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.cause, readError);
      assert.deepEqual(error.errors, [readError, closeError]);
      assert.match(error.message, /read failed.*dslyx\.json.*close failed/);
      return true;
    });
    assert.equal(closer.mock.callCount(), 1);
  } finally {
    reader.mock.restore();
    closer.mock.restore();
    syncBuiltinESMExports();
  }
});
