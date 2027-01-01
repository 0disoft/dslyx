import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { spawnSync } from "node:child_process";
import { scaffold } from "../src/scaffold.mjs";
import { update } from "../src/update.mjs";
import { digest, version } from "../src/ownership.mjs";

const manifest = ".dslyx/settings.json";
const vendor = "dslyx/vendor/settings.mjs";
const schema = "dslyx/vendor/schema.mjs";
const read = (dir, file) => fs.readFileSync(join(dir, file));
const save = (dir, file, data) => fs.writeFileSync(join(dir, file), data);
const record = (dir) => JSON.parse(read(dir, manifest).toString());
function snapshot(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .sort()
    .map((file) => [file, fs.statSync(join(dir, file)).isDirectory() ? null : read(dir, file)]);
}
function command(dir, options = [], code = 0, bin = "bin/dslyx.mjs") {
  const result = spawnSync(process.execPath, [bin, "update", dir, ...options, "--json"], {
    encoding: "utf8",
  });
  assert.equal(result.status, code, result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}
function root(t) {
  const base = fs.mkdtempSync(join(tmpdir(), "dslyx update "));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
}
async function earlier(t) {
  const dir = join(root(t), "dsh-early");
  await scaffold("create", dir, "settings", true);
  const data = record(dir);
  data.generatedBy = "1.0.0-rc.1";
  for (const file of [vendor, schema]) {
    const bytes = Buffer.concat([Buffer.from("// previous bundle\n"), read(dir, file)]);
    save(dir, file, bytes);
    data.files[file] = {
      owner: "vendor",
      original: digest(bytes),
      sha256: digest(bytes),
      version: data.generatedBy,
    };
  }
  save(dir, manifest, JSON.stringify(data));
  return dir;
}

test("a newer generator updates verified vendor files only and can undo the complete change", async (t) => {
  const base = root(t);
  const dir = join(base, "dsh-demo");
  await scaffold("create", dir, "settings", true);
  const original = record(dir);
  assert.equal(original.generatedBy, version);
  for (const [file, row] of Object.entries(original.files)) {
    assert.equal(row.original, digest(read(dir, file)));
    assert.equal(row.owner, file.startsWith("dslyx/vendor/") ? "vendor" : "user");
  }
  assert.equal(original.files["client.mjs"].owner, "user");
  assert.equal(original.files["dslyx/definition.mjs"].owner, "user");
  const edited = Buffer.from([0xef, 0xbb, 0xbf, 47, 47, 32, 13, 10, 255]);
  save(dir, "dslyx/definition.mjs", edited);
  // Build a second, independent CLI from a changed runtime, without editing the checkout.
  const tool = join(base, "tool");
  for (const file of [vendor, schema]) assert.ok(read(dir, file).includes(fs.readFileSync("LICENSE")));
  for (const folder of ["bin", "src", "templates"])
    fs.cpSync(folder, join(tool, folder), { recursive: true });
  fs.copyFileSync("LICENSE", join(tool, "LICENSE"));
  fs.symlinkSync(resolve("node_modules"), join(tool, "node_modules"), "junction");
  save(tool, "package.json", JSON.stringify({ version: "1.1.0-test.1", type: "module" }));
  fs.appendFileSync(join(tool, "src/fields.mjs"), '\nconsole.info("next fixture");\n');
  const run = (args = [], code = 0) => command(dir, args, code, join(tool, "bin/dslyx.mjs"));
  const before = snapshot(dir);
  const preview = run();
  assert.deepEqual(
    preview.changes.filter((c) => c.status === "update").map((c) => c.file),
    [vendor, schema],
  );
  assert.deepEqual(snapshot(dir), before);
  const applied = run(["--write"]);
  assert.equal(applied.written, 3);
  assert.equal(record(dir).files[vendor].version, "1.1.0-test.1");
  assert.equal(record(dir).files[vendor].original, original.files[vendor].original);
  assert.equal(record(dir).files[vendor].sha256, digest(read(dir, vendor)));
  assert.deepEqual(read(dir, "dslyx/definition.mjs"), edited);
  const after = snapshot(dir);
  assert.equal(run(["--write"]).written, 0);
  const restore = ["--restore", applied.backup];
  assert.equal(run(restore).written, 0);
  assert.deepEqual(snapshot(dir), after);
  const changed = read(dir, schema);
  save(dir, schema, "user changes");
  const conflict = snapshot(dir);
  assert.ok(run([...restore, "--write"], 1).blocked);
  assert.deepEqual(snapshot(dir), conflict);
  save(dir, schema, changed);
  assert.equal(run([...restore, "--write"]).written, 3);
  for (const [file, bytes] of before) if (bytes) assert.deepEqual(read(dir, file), bytes);
  assert.equal(run([...restore, "--write"]).written, 0);
});
test("modified, missing and legacy files are never adopted or overwritten", async (t) => {
  const dir = await earlier(t);
  const custom = Buffer.from([0xff, 13, 10]);
  save(dir, vendor, custom);
  assert.equal(
    (await update(dir, { write: true })).changes.find((c) => c.file === vendor).status,
    "modified",
  );
  assert.deepEqual(read(dir, vendor), custom);
  fs.rmSync(join(dir, schema));
  assert.equal((await update(dir, { write: true })).written, 0);
  assert.ok(!fs.existsSync(join(dir, schema)));
  fs.rmSync(join(dir, manifest));
  const before = snapshot(dir);
  const plan = command(dir, ["--write"]);
  const row = plan.changes.find((c) => c.file === vendor);
  assert.equal(row.status, "untracked");
  assert.notEqual(row.current, row.target);
  assert.equal(plan.written, 0);
  assert.deepEqual(snapshot(dir), before);
});
test("injected partial writes roll back multiple vendors, metadata and backup directories", async (t) => {
  const dir = await earlier(t);
  const before = snapshot(dir);
  const original = fs.writeFileSync;
  let count = 0;
  const stub = t.mock.method(fs, "writeFileSync", (fd, data, opts) => {
    if (typeof fd === "number" && ++count === 4) {
      original(fd, data.slice(0, 7));
      throw Error("disk full");
    }
    return original(fd, data, opts);
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(update(dir, { write: true }), /disk full/);
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(snapshot(dir), before);
  assert.equal((await update(dir, { write: true })).written, 3);
  assert.equal((await update(dir, { write: true })).written, 0);
});
test("unsafe parents, edited records and corrupt backups cannot redirect writes", async (t) => {
  const dir = await earlier(t);
  const data = record(dir);
  data.files["dslyx/definition.mjs"].owner = "vendor";
  save(dir, manifest, JSON.stringify(data));
  await assert.rejects(update(dir, { write: true }), /Invalid generation record/);
  const clean = await earlier(t);
  const { backup } = await update(clean, { write: true });
  save(clean, ".dslyx/backups/" + backup + "/" + vendor, "corrupt");
  const before = snapshot(clean);
  await assert.rejects(update(clean, { write: true, restore: backup }), /Damaged backup/);
  assert.deepEqual(snapshot(clean), before);
  const outside = root(t);
  fs.rmSync(join(clean, ".dslyx"), { recursive: true });
  fs.symlinkSync(outside, join(clean, ".dslyx"), "junction");
  await assert.rejects(update(clean, { write: true }), /Unsafe directory/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test("an edit made between vendor replacements survives rollback", async (t) => {
  const dir = await earlier(t);
  const old = read(dir, vendor);
  const meta = read(dir, manifest);
  const original = fs.writeFileSync;
  let count = 0;
  const stub = t.mock.method(fs, "writeFileSync", (fd, data, opts) => {
    const result = original(fd, data, opts);
    if (typeof fd === "number" && ++count === 2) original(join(dir, schema), "concurrent edit");
    return result;
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(update(dir, { write: true }), /File changed before update/);
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(read(dir, vendor), old);
  assert.deepEqual(read(dir, manifest), meta);
  assert.equal(read(dir, schema).toString(), "concurrent edit");
});

test("add never claims previously existing files and add settings stays a demo", async (t) => {
  const dir = root(t);
  save(dir, "package.json", "{}");
  await scaffold("add", dir, "settings", true);
  assert.equal(record(dir).persistent, false);
  fs.rmSync(join(dir, manifest));
  const before = snapshot(dir);
  assert.equal((await scaffold("add", dir, "settings", true)).written, 0);
  assert.deepEqual(snapshot(dir), before);
  fs.rmSync(join(dir, "dslyx/settings.d.mts"));
  await scaffold("add", dir, "settings", true);
  assert.deepEqual(Object.keys(record(dir).files), ["dslyx/settings.d.mts"]);
  assert.equal(
    (await update(dir, { write: true })).changes.find((c) => c.file === vendor).status,
    "untracked",
  );
});

test("ordinary updates cannot mix a 0.x persistent settings project with 1.x vendor files", async (t) => {
  const dir = await earlier(t);
  const data = record(dir);
  data.generatedBy = "0.1.0-rc.5";
  save(dir, manifest, JSON.stringify(data));
  const before = snapshot(dir);
  for (const write of [false, true]) {
    await assert.rejects(update(dir, { write }), /migration-1/);
    assert.deepEqual(snapshot(dir), before);
  }
  data.generatedBy = version;
  data.files[vendor].version = "0.1.0-rc.5";
  save(dir, manifest, JSON.stringify(data));
  await assert.rejects(update(dir, { write: true }), /migration-1/);
});

test("a partial persistent vendor upgrade never mixes a local runtime with a new schema", async (t) => {
  for (const condition of ["modified", "missing", "untracked"]) {
    const dir = await earlier(t);
    if (condition === "modified") save(dir, vendor, "// local runtime");
    if (condition === "missing") fs.unlinkSync(join(dir, vendor));
    if (condition === "untracked") {
      const data = record(dir);
      delete data.files[vendor];
      save(dir, manifest, JSON.stringify(data));
    }
    const before = snapshot(dir);
    const plan = await update(dir, { write: true });
    assert.equal(plan.changes.find((c) => c.file === vendor).status, condition);
    assert.equal(plan.blocked, true);
    assert.equal(command(dir, ["--write"], 1).blocked, true);
    assert.equal(plan.written, 0);
    assert.deepEqual(snapshot(dir), before);
  }
});

test("explain separates runtime provenance, target controls and manual select sites", async (t) => {
  const dir = await earlier(t);
  const data = record(dir);
  data.generatedBy = "1.10.0";
  data.files[vendor].version = "1.23.0";
  save(dir, manifest, JSON.stringify(data));
  save(dir, "currency.tsx", [
    'const comment = "<select />";',
    'const field = <select><option>private-label</option></select>;',
    'React.createElement("select", {});',
    'renderSelect(React, props);',
    'throw Error("never execute this source");',
  ].join("\n"));
  save(dir, "invalid.ts", "const broken = ;");
  const before = snapshot(dir);
  const plain = command(dir);
  assert.equal(Object.hasOwn(plain, "explanation"), false);
  const { explanation, ...preview } = command(dir, ["--explain"]);
  assert.deepEqual(plain, preview);
  assert.equal(explanation.target, version);
  const runtime = explanation.modules.find((m) => m.file === vendor);
  assert.equal(runtime.generatedBy, "1.10.0");
  assert.equal(runtime.from, "1.23.0");
  assert.equal(runtime.action, "replace");
  assert.equal(runtime.nativeOptionColors, "after-rebuild");
  assert.deepEqual(runtime.controls, ["LanguagePicker", "Field(select)"]);
  assert.deepEqual(explanation.modules.find((m) => m.file === schema).controls, []);
  assert.deepEqual(explanation.sites.map((s) => [s.file, s.line, s.kind]), [
    ["currency.tsx", 2, "native"], ["currency.tsx", 3, "native"], ["currency.tsx", 4, "manual"],
  ]);
  assert.deepEqual(explanation.incomplete, ["invalid.ts"]);
  assert.doesNotMatch(JSON.stringify(explanation), /private-label/);
  const human = spawnSync(process.execPath, ["bin/dslyx.mjs", "update", dir, "--explain"],
    { encoding: "utf8" });
  assert.equal(human.status, 0, human.stderr);
  assert.match(human.stdout, /generated 1\.10\.0, last installed 1\.23\.0/);
  assert.match(human.stdout, /currency\.tsx:2:\d+ · native select · manual review/);
  assert.match(command(dir, ["--explain", "--write"], 2).error, /read-only/);
  assert.match(command(dir, ["--explain", "--restore", "abc"], 2).error, /read-only/);
  assert.deepEqual(snapshot(dir), before);
  const applied = command(dir, ["--write"]);
  assert.ok(applied.backup);
  const after = command(dir, ["--explain"]).explanation.modules.find((m) => m.file === vendor);
  assert.equal(after.generatedBy, "1.10.0");
  assert.equal(after.from, version);
  assert.equal(after.action, "keep");
  assert.equal(after.nativeOptionColors, "in-vendor");
  assert.equal(command(dir, ["--write"]).written, 0);
  assert.equal(command(dir, ["--restore", applied.backup, "--write"]).written, applied.written);
  for (const [file, bytes] of before) if (bytes) assert.deepEqual(read(dir, file), bytes);
});

test("explain respects a blocked vendor set and leaves direct-only controls unmanaged", async (t) => {
  const dir = await earlier(t);
  save(dir, vendor, "// local runtime");
  const before = snapshot(dir);
  const { explanation, ...result } = command(dir, ["--explain"], 1);
  assert.deepEqual(result, command(dir, [], 1));
  assert.equal(explanation.modules.find((m) => m.file === vendor).action, "manual");
  assert.equal(explanation.modules.find((m) => m.file === vendor).nativeOptionColors, "unconfirmed");
  assert.equal(explanation.modules.find((m) => m.file === schema).action, "blocked");
  assert.deepEqual(snapshot(dir), before);

  const direct = root(t);
  save(direct, "package.json", "{}");
  save(direct, "client.ts", 'React.createElement("select", {});');
  const original = snapshot(direct);
  const report = command(direct, ["--explain"]);
  assert.deepEqual(report.changes, []);
  assert.deepEqual(report.explanation.modules, []);
  assert.equal(report.explanation.sites[0].kind, "native");
  assert.equal(command(direct, ["--write"]).written, 0);
  assert.deepEqual(snapshot(direct), original);
});

test("restore rejects a truncated plan even when every remaining file is valid", async (t) => {
  const dir = await earlier(t);
  const { backup } = await update(dir, { write: true });
  const path = ".dslyx/backups/" + backup + "/plan.json";
  const plan = JSON.parse(read(dir, path));
  assert.ok(plan.rows.length > 1);
  plan.rows.pop();
  save(dir, path, JSON.stringify(plan));
  const before = snapshot(dir);
  await assert.rejects(update(dir, { write: true, restore: backup }), /Damaged backup plan/);
  assert.deepEqual(snapshot(dir), before);
});

test("a matching plan digest cannot authorize restoring a user file alongside vendors", async (t) => {
  const dir = await earlier(t);
  const { backup } = await update(dir, { write: true });
  const source = join(dir, ".dslyx/backups", backup);
  const plan = JSON.parse(read(source, "plan.json"));
  const file = "dslyx/definition.mjs";
  const content = "previous definition";
  plan.rows.push({ file, before: digest(content), after: digest(read(dir, file)) });
  const bytes = JSON.stringify(plan);
  const restore = digest(bytes);
  const target = join(dir, ".dslyx/backups", restore);
  fs.cpSync(source, target, { recursive: true });
  save(target, "plan.json", bytes);
  save(target, file, content);
  const before = snapshot(dir);
  await assert.rejects(update(dir, { write: true, restore }), /Invalid backup entry/);
  assert.deepEqual(snapshot(dir), before);
});

test("a close failure during restore rolls back the full tree and leaves the backup reusable", async (t) => {
  const dir = await earlier(t);
  const original = snapshot(dir);
  const previousRecord = read(dir, manifest);
  const { backup } = await update(dir, { write: true });
  const upgraded = snapshot(dir);
  const write = fs.writeFileSync;
  const close = fs.closeSync;
  const failure = Error("delayed write error on close");
  let recordFd;
  const writer = t.mock.method(fs, "writeFileSync", (fd, bytes, options) => {
    write(fd, bytes, options);
    if (typeof fd === "number" && previousRecord.equals(Buffer.from(bytes))) recordFd = fd;
  });
  const closer = t.mock.method(fs, "closeSync", (fd) => {
    close(fd);
    if (fd === recordFd) {
      recordFd = undefined;
      throw failure;
    }
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(update(dir, { write: true, restore: backup }), (e) => e === failure);
  } finally {
    closer.mock.restore();
    writer.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(snapshot(dir), upgraded);
  const restored = await update(dir, { write: true, restore: backup });
  assert.equal(restored.written, 3);
  for (const [file, bytes] of original) if (bytes) assert.deepEqual(read(dir, file), bytes);
});

test("a partial restore backs up only the outstanding changes and can itself be undone", async (t) => {
  const dir = await earlier(t);
  const original = snapshot(dir);
  const { backup } = await update(dir, { write: true });
  save(dir, vendor, read(dir, ".dslyx/backups/" + backup + "/" + vendor));
  const partial = snapshot(dir);
  const restore = await update(dir, { write: true, restore: backup });
  assert.equal(restore.blocked, false);
  assert.equal(restore.written, 2);
  assert.equal(restore.changes.find((row) => row.file === vendor).status, "unchanged");
  for (const [file, bytes] of original) if (bytes) assert.deepEqual(read(dir, file), bytes);
  const base = ".dslyx/backups/" + restore.backup + "/";
  const plan = JSON.parse(read(dir, base + "plan.json"));
  assert.deepEqual(plan.rows.map((row) => row.file).sort(), [schema, manifest].sort());
  assert.equal(fs.existsSync(join(dir, base, vendor)), false);
  const complete = snapshot(dir);
  const retry = await update(dir, { write: true, restore: backup });
  assert.equal(retry.blocked, false);
  assert.equal(retry.written, 0);
  assert.equal(retry.backup, null);
  assert.deepEqual(snapshot(dir), complete);
  const undo = await update(dir, { write: true, restore: restore.backup });
  assert.equal(undo.written, 2);
  for (const [file, bytes] of partial) if (bytes) assert.deepEqual(read(dir, file), bytes);
});

test("restore validates vendor paths without loading the bundler", async (t) => {
  const dir = await earlier(t);
  const before = snapshot(dir);
  const { backup } = await update(dir, { write: true });
  const guard = `
    import { registerHooks } from "node:module";
    registerHooks({
      resolve(specifier, context, next) {
        if (specifier === "esbuild") throw Error("Restore must not rebuild vendor bundles");
        return next(specifier, context);
      },
    });
  `;
  const result = spawnSync(process.execPath, [
    "--import", "data:text/javascript," + encodeURIComponent(guard),
    "bin/dslyx.mjs", "update", dir, "--restore", backup, "--write", "--json",
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(JSON.parse(result.stdout).written, 3);
  for (const [file, bytes] of before) if (bytes) assert.deepEqual(read(dir, file), bytes);
});

test("rollback preserves a changed backup instead of installing it as the original", async (t) => {
  const dir = await earlier(t);
  const metadata = read(dir, manifest);
  const oldSchema = read(dir, schema);
  const failure = Error("disk full");
  const original = fs.writeFileSync;
  let backup;
  const stub = t.mock.method(fs, "writeFileSync", (fd, data, opts) => {
    const root = join(dir, ".dslyx/backups");
    if (typeof fd === "number" && fs.existsSync(root)) {
      const prior = join(root, fs.readdirSync(root)[0], vendor);
      if (fs.existsSync(prior)) {
        backup = prior;
        original(prior, "changed during update");
        original(fd, data.slice(0, 7));
        throw failure;
      }
    }
    return original(fd, data, opts);
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(update(dir, { write: true }), (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.cause, failure);
      assert.match(error.message, /disk full.*Rollback incomplete/);
      assert.ok(error.message.includes(join(dir, vendor)));
      assert.ok(error.message.includes(backup));
      return true;
    });
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(fs.readFileSync(backup, "utf8"), "changed during update");
  assert.equal(fs.existsSync(join(dir, vendor)), false);
  assert.deepEqual(read(dir, manifest), metadata);
  assert.deepEqual(read(dir, schema), oldSchema);
});
