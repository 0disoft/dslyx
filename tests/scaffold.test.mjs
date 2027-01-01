import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { scaffold } from "../src/scaffold.mjs";

function repo(t) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-scaffold-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "package.json"), "{}");
  return root;
}
const cli = (...args) =>
  JSON.parse(execFileSync(process.execPath, ["bin/dslyx.mjs", ...args, "--json"]));

test("preview is read-only and selected features are independent", async (t) => {
  const root = repo(t);
  const preview = cli("add", root, "--feature", "settings");
  assert.equal(preview.written, 0);
  assert.deepEqual(readdirSync(root), ["package.json"]);
  const applied = cli("add", root, "--feature", "settings", "--write");
  assert.deepEqual(preview.changes, applied.changes);
  assert.equal(applied.written, 3);
  assert.equal(cli("add", root, "--feature", "settings", "--write").written, 0);
  assert.equal(readFileSync(join(root, "package.json"), "utf8"), "{}");
  assert.ok(!existsSync(join(root, "dslyx/list.mjs")));
  for (const feature of ["check", "language", "custom", "list"]) {
    assert.ok((await scaffold("add", root, feature, true)).written > 0);
    assert.equal((await scaffold("add", root, feature, true)).written, 0);
  }
});

test("a conflict prevents every planned write, even when an earlier file is missing", async (t) => {
  const root = repo(t);
  await scaffold("add", root, "list", true);
  const vendor = join(root, "dslyx/vendor/list.mjs");
  const edit = join(root, "dslyx/list.mjs");
  rmSync(vendor);
  writeFileSync(edit, "// own changes");
  const result = await scaffold("add", root, "list", true);
  assert.equal(result.blocked, true);
  assert.equal(result.written, 0);
  assert.ok(!existsSync(vendor));
  assert.equal(readFileSync(edit, "utf8"), "// own changes");
});

test("reject links and unsafe or unrelated creation targets", async (t) => {
  const root = repo(t);
  const other = repo(t);
  symlinkSync(other, join(root, "dslyx"), "junction");
  await assert.rejects(scaffold("add", root, "custom", true), /Unsafe/);
  assert.deepEqual(readdirSync(other), ["package.json"]);
  await assert.rejects(scaffold("create", join(root, "dsh-x;foo"), "settings", true), /lowercase/);
  await assert.rejects(scaffold("add", root, "../settings", true), /Invalid/);
  const target = join(root, "dsh-demo");
  cli("create", target, "--template", "list", "--dry-run");
  assert.ok(!existsSync(target));
  await scaffold("create", target, "list", true);
  await assert.rejects(scaffold("create", target, "custom", true), /empty/);
  const entry = join(target, "client.mjs");
  writeFileSync(entry, "// changed");
  assert.equal((await scaffold("create", target, "list", true)).blocked, true);
  assert.equal(readFileSync(entry, "utf8"), "// changed");
});

test("language-only integration follows the host and releases its subscription", async (t) => {
  const root = repo(t);
  await scaffold("add", root, "language", true);
  const { language } = await import(pathToFileURL(join(root, "dslyx/vendor/language.mjs")));
  let dispose,
    released = false;
  const ctx = {
    effect: (setup) => (dispose = setup()),
    locale: { getLocale: () => ({ active: "ko" }), subscribe: () => () => (released = true) },
  };
  const { store } = language(ctx, {}, "test");
  assert.equal(store.t("common.save"), "저장");
  dispose();
  assert.equal(released, true);
});

test("only a new settings project owns the host schema and configForms injection", async (t) => {
  const base = repo(t);
  for (const layout of ["settings", "list", "custom"]) {
    const dir = join(base, "dsh-" + layout);
    await scaffold("create", dir, layout, true);
    const read = (file) => readFileSync(join(dir, file), "utf8");
    const ownsSchema = layout === "settings";
    assert.equal(read("client.mjs").includes('"configForms"'), ownsSchema);
    assert.equal(read("index.js").includes("export const Config"), ownsSchema);
    assert.equal(
      Boolean(JSON.parse(read("package.json")).dependencies?.["@deepseek-ai/schemastery"]),
      ownsSchema,
    );
    assert.equal(cli("check", dir).warnings, 0);
    writeFileSync(join(dir, "locale/ko.json"), '{"meta":{"title":"테스트"}}');
    assert.throws(
      () => cli("check", dir),
      (error) => error.status === 1,
    );
  }
  await scaffold("add", base, "settings", true);
  assert.ok(!existsSync(join(base, "index.js")));
  assert.ok(!readFileSync(join(base, "dslyx/settings.mjs"), "utf8").includes("persistent"));
});

test("partial writes roll back only new entries and allow a clean retry", async (t) => {
  for (const command of ["create", "add"]) {
    const root = repo(t);
    const dir = command === "create" ? join(root, "dsh-retry") : root;
    const original = fs.writeFileSync;
    let writes = 0;
    const failure = new Error("simulated disk full");
    const stub = t.mock.method(fs, "writeFileSync", (fd, data, options) => {
      if (typeof fd === "number" && ++writes === 2) {
        original(fd, data.slice(0, 4));
        throw failure;
      }
      return original(fd, data, options);
    });
    try {
      syncBuiltinESMExports();
      await assert.rejects(scaffold(command, dir, "list", true), (e) => e === failure);
    } finally {
      stub.mock.restore();
      syncBuiltinESMExports();
    }
    assert.deepEqual(readdirSync(root), ["package.json"]);
    assert.equal(readFileSync(join(root, "package.json"), "utf8"), "{}");
    assert.ok((await scaffold(command, dir, "list", true)).written > 0);
  }
});

test("rollback preserves concurrent edits and reports the original failure", async (t) => {
  const root = repo(t);
  const dir = join(root, "dsh-retry");
  const first = join(dir, "locale/en.json");
  const original = fs.writeFileSync;
  const failure = new Error("simulated write failure");
  let writes = 0;
  const stub = t.mock.method(fs, "writeFileSync", (fd, data, options) => {
    if (typeof fd === "number" && ++writes === 2) {
      original(first, "user edit");
      throw failure;
    }
    return original(fd, data, options);
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(scaffold("create", dir, "custom", true), (error) => {
      assert.equal(error.cause, failure);
      assert.match(error.message, /Preserved changed file/);
      return true;
    });
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(readFileSync(first, "utf8"), "user edit");
  assert.deepEqual(readdirSync(join(dir, "locale")), ["en.json"]);
});

test("a transient file identity failure rolls back create and allows a clean retry", async (t) => {
  const root = repo(t);
  const dir = join(root, "dsh-retry");
  const original = fs.fstatSync;
  const failure = Error("identity lookup failed");
  let calls = 0;
  const stub = t.mock.method(fs, "fstatSync", (fd, options) => {
    if (++calls === 2) throw failure;
    return original(fd, options);
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(scaffold("create", dir, "custom", true), (e) => e === failure);
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(readdirSync(root), ["package.json"]);
  assert.ok((await scaffold("create", dir, "custom", true)).written > 0);
});

test("failed writes retain their cause and identify files that cannot be safely removed", async (t) => {
  const root = repo(t);
  const original = fs.writeFileSync;
  const failure = Error("disk full");
  const write = t.mock.method(fs, "writeFileSync", (fd, data) => {
    original(fd, data.slice(0, 3));
    throw failure;
  });
  const stat = t.mock.method(fs, "fstatSync", () => {
    throw Error("identity lookup failed");
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(scaffold("add", root, "check", true), (error) => {
      assert.match(error.message, /disk full.*Rollback incomplete.*dslyx\.json.*identity lookup failed/);
      assert.equal(error.cause.cause, failure);
      return true;
    });
  } finally {
    write.mock.restore();
    stat.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(readFileSync(join(root, "dslyx.json")).length, 3);
});

test("packed starters contain the client bundle and all host entry imports", async t => {
  const parent = repo(t);
  for (const feature of ["settings", "list", "custom"]) {
    const dir = join(parent, "dsh-" + feature);
    await scaffold("create", dir, feature, true);
    fs.mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib/client.js"), "// client");
    const args = ["pack", "--dry-run", "--ignore-scripts", "--json"];
    const npm = process.env.npm_execpath;
    const output = JSON.parse(npm
      ? execFileSync(process.execPath, [npm, ...args], { cwd: dir })
      : execFileSync("npm", args, { cwd: dir }));
    const paths = (Array.isArray(output) ? output[0] : output["dsh-" + feature]).files.map(file => file.path);
    for (const file of ["lib/client.js", "index.js", "cordis.patch.yml", "locale/en.json", "locale/ko.json"])
      assert.ok(paths.includes(file), feature + ": " + file);
    if (feature === "settings") {
      for (const file of ["dslyx/definition.mjs", "dslyx/vendor/schema.mjs"])
        assert.ok(paths.includes(file), file);
    }
  }
});
