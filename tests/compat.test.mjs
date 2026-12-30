import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  cpSync,
  rmSync,
  readdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { doctor } from "../src/doctor.mjs";
import { compat, analyze } from "../src/compat.mjs";
const cli = resolve("bin/dslyx.mjs");
function project(t) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-compat-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "target");
  cpSync("fixtures/settings", dir, { recursive: true });
  const entry = join(dir, "client.js");
  const src = readFileSync(entry, "utf8");
  const binary = join(root, "host/lib/bin.js");
  mkdirSync(join(root, "host/lib"), { recursive: true });
  writeFileSync(
    join(root, "host/package.json"),
    JSON.stringify({
      name: "@deepseek-ai/dsh",
      version: "0.4.0-alpha.1",
      bin: { dsh: "lib/bin.js" },
    }),
  );
  const sentinel = join(root, "seen");
  writeFileSync(
    binary,
    `#!/bin/sh
echo "$$" > "${sentinel}"
echo "$HOME" >> "${sentinel}"
exec sleep 90
`,
    { mode: 0o755 },
  );
  return { root, dir, entry, src, binary, sentinel };
}
test("pinned static contracts never execute host or project and hash the actual build", async (t) => {
  const { dir, entry, src, binary, sentinel } = project(t);
  writeFileSync(entry, 'throw Error("never run");\n' + src);
  const { analysis, cells } = await compat(dir);
  assert.deepEqual(
    cells.map((c) => c.version),
    ["0.4.0-alpha.1", "0.4.0-rc.1"],
  );
  assert.ok(cells.every((c) => c.inference === "matched" && c.status === "unverified"));
  assert.equal(analysis.slots[0].slot, "settings.section");
  assert.equal((await compat(dir, { host: [binary] })).cells[0].version, cells[0].version);
  for (const opts of [{ run: true }, { "trust-build": true }]) {
    await assert.rejects(compat(dir, { host: [binary], ...opts }), /--trust-build/);
  }
  assert.equal(existsSync(sentinel), false);
  writeFileSync(entry, src);
  assert.notEqual(analyze(dir).artifact.sha256, analysis.artifact.sha256);
});
test("missing services and slot collisions are distinct static failures", async (t) => {
  const { dir, entry, src, binary, sentinel } = project(t);
  writeFileSync(entry, src.replace('"slots", ', ""));
  const result = await compat(dir, { host: [binary], run: true, "trust-build": true });
  assert.deepEqual(result.analysis.issues, [{ code: "missing-service", service: "slots" }]);
  assert.equal(result.cells[0].reason, "static-conflict");
  assert.equal(existsSync(sentinel), false);
  writeFileSync(
    entry,
    src.replace(
      "// @baseline-probe",
      'ctx.slots.register({name:"settings.section",id:"dslyx-settings"},Settings);',
    ),
  );
  assert.equal(analyze(dir).issues[0].code, "duplicate-registration");
});
test("unknown host and incomplete build do not claim a runtime pass", async (t) => {
  const { dir, entry, binary, sentinel } = project(t);
  const options = { host: [binary, entry], run: true, "trust-build": true };
  rmSync(join(dir, "index.js"));
  const result = await compat(dir, options);
  assert.deepEqual(
    result.cells.map((c) => c.reason),
    ["build-required", "unsupported-host"],
  );
  assert.equal(existsSync(sentinel), false);
  if (process.platform !== "win32") {
    symlinkSync(entry, join(dir, "index.js"));
    assert.equal(analyze(dir).artifact, null);
  }
});
test("CLI refuses untrusted execution before touching the executable", (t) => {
  const { binary, dir, sentinel } = project(t);
  const result = spawnSync(
    process.execPath,
    [cli, "compat", dir, "--json", "--host", binary, "--run"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 2);
  assert.match(JSON.parse(result.stdout).error, /trust-build/);
  assert.ok(!existsSync(sentinel));
});
if (process.platform !== "win32")
  test("compat distinguishes spawn errors, failed version commands and mismatches", async (t) => {
    const { binary, dir } = project(t);
    async function check(reason) {
      const { cells: [cell] } = await compat(dir, {
        host: [binary], run: true, "trust-build": true, timeout: "5000",
      });
      assert.equal(cell.status, "unverified");
      assert.equal(cell.stage, "version");
      assert.equal(cell.reason, reason);
      assert.doesNotMatch(JSON.stringify(cell), /private-output/);
      return cell;
    }
    chmodSync(binary, 0o644);
    assert.equal((await check("host-spawn-failed")).errorCode, "EACCES");
    chmodSync(binary, 0o755);
    writeFileSync(binary, "#!/bin/sh\necho private-output >&2\nexit 5\n");
    assert.equal((await check("host-version-failed")).exitCode, 5);
    writeFileSync(binary, "#!/bin/sh\nkill -TERM $$\n");
    assert.equal((await check("host-version-failed")).signal, "SIGTERM");
    writeFileSync(binary, "#!/bin/sh\necho other\n");
    await check("host-version-mismatch");
  });
if (process.platform !== "win32")
  test("CLI reports an invalid temporary directory before executing the host", (t) => {
    const { binary, dir, sentinel } = project(t);
    const result = spawnSync(
      process.execPath,
      [cli, "compat", dir, "--host", binary, "--run", "--trust-build", "--json"],
      { encoding: "utf8", env: { ...process.env, TMPDIR: binary } },
    );
    assert.equal(result.status, 2);
    const [cell] = JSON.parse(result.stdout).cells;
    assert.equal(cell.status, "unverified");
    assert.equal(cell.stage, "profile");
    assert.equal(cell.reason, "profile-create-failed");
    assert.equal(cell.errorCode, "ENOTDIR");
    assert.deepEqual(cell.steps, []);
    assert.ok(!existsSync(sentinel));
  });
if (process.platform !== "win32")
  for (const forced of [false, true])
    test(
      forced ? "worker cleans up after CLI SIGKILL" : "timeout reaps child and removes profile",
      async (t) => {
        const { dir, binary, sentinel, root } = project(t);
        const args = [
          cli,
          "compat",
          dir,
          "--json",
          "--host",
          binary,
          "--run",
          "--trust-build",
          "--timeout",
          forced ? "60000" : "1500",
        ];
        const child = spawn(process.execPath, args, { env: { ...process.env, TMPDIR: root } });
        const done = once(child, "close");
        let stdout = "";
        child.stdout.on("data", (b) => (stdout += b));
        t.after(() => child.kill("SIGKILL"));
        for (let i = 0; i < 200 && !existsSync(sentinel); i++) await sleep(25);
        const [pid, home] = readFileSync(sentinel, "utf8").trim().split("\n");
        assert.equal(home.startsWith(root + "/dslyx-compat-"), true);
        if (forced) child.kill("SIGKILL");
        const [code] = await done;
        if (!forced) {
          assert.equal(code, 2);
          const [cell] = JSON.parse(stdout).cells;
          assert.equal(cell.status, "unverified");
          assert.equal(cell.reason, "timeout");
        }
        for (let i = 0; i < 200 && existsSync(home); i++) await sleep(25);
        assert.equal(existsSync(home), false);
        assert.throws(() => process.kill(Number(pid), 0), { code: "ESRCH" });
        assert.deepEqual(readdirSync(root).sort(), ["host", "seen", "target"]);
      },
    );

test("doctor and compat require an exact settings plugin entry in an array", (t) => {
  const { dir } = project(t);
  const manifest = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(manifest));
  const plugin = "@deepseek-ai/dsh-client-ui-settings";
  for (const [inject, injected] of [
    [plugin, false],
    [[plugin + "-extra"], false],
    [["other", plugin], true],
  ]) {
    pkg.dsh.client.inject = inject;
    writeFileSync(manifest, JSON.stringify(pkg));
    assert.deepEqual(doctor(dir).manifest, { required: plugin, injected });
    assert.deepEqual(analyze(dir).issues, injected ? [] : [{ code: "missing-service", service: plugin }]);
  }
});

test("direct locale calls require injection and missing settings owner is reported", (t) => {
  const { dir, entry, src } = project(t);
  writeFileSync(
    entry,
    src.replace('"locale", ', "").replace("// @baseline-probe", 'ctx.locale.bind("demo");'),
  );
  const manifest = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(manifest));
  delete pkg.dsh.client.inject;
  writeFileSync(manifest, JSON.stringify(pkg));
  assert.deepEqual(analyze(dir).issues, [
    { code: "missing-service", service: "locale" },
    { code: "missing-service", service: "@deepseek-ai/dsh-client-ui-settings" },
  ]);
});

if (process.platform !== "win32")
  test("profile cleanup failure preserves the original host failure and reports both", (t) => {
    const { root, binary, dir } = project(t);
    writeFileSync(binary, "#!/bin/sh\nexit 5\n");
    const preload = join(root, "cleanup.cjs");
    writeFileSync(preload, `
      if (process.argv[1]?.endsWith("compat-worker.mjs")) {
        const fs = require("node:fs");
        const remove = fs.rmSync;
        fs.rmSync = (path, options) => {
          if (path === process.env.TMPDIR)
            throw Object.assign(Error("private-output"), { code: "EBUSY" });
          return remove(path, options);
        };
        require("node:module").syncBuiltinESMExports();
      }
    `);
    const result = spawnSync(
      process.execPath,
      [cli, "compat", dir, "--host", binary, "--run", "--trust-build", "--json"],
      {
        encoding: "utf8",
        env: { ...process.env, TMPDIR: root, NODE_OPTIONS: '--require "' + preload + '"' },
      },
    );
    assert.equal(result.status, 2);
    const [cell] = JSON.parse(result.stdout).cells;
    assert.equal(cell.status, "unverified");
    assert.equal(cell.reason, "host-version-failed");
    assert.equal(cell.exitCode, 5);
    assert.equal(cell.cleanupErrorCode, "EBUSY");
    assert.doesNotMatch(result.stdout + result.stderr, /private-output/);
  });

if (process.platform !== "win32")
  test("compat retains profile exit codes and early web host signals", async (t) => {
    const { binary, dir } = project(t);
    async function probe(script) {
      writeFileSync(binary, `#!/bin/sh
if [ "$1" = "--version" ]; then echo 0.4.0-alpha.1; exit 0; fi
echo private-output >&2
${script}
`);
      const { cells: [cell] } = await compat(dir, {
        host: [binary], run: true, "trust-build": true, timeout: "5000",
      });
      assert.equal(cell.status, "unverified");
      assert.doesNotMatch(JSON.stringify(cell), /private-output/);
      return cell;
    }
    const profile = await probe("exit 17");
    assert.equal(profile.stage, "profile");
    assert.equal(profile.reason, "profile-init");
    assert.equal(profile.exitCode, 17);
    assert.equal(profile.signal, undefined);
    const web = await probe(`
if [ "$2" = "--dump-config" ]; then
  mkdir -p "$DSH_HOME/profiles/web"
  echo '{"dependencies":{},"dsh":{"profile":{"bundles":[]}}}' > "$DSH_HOME/profiles/web/package.json"
  exit 0
fi
kill -TERM $$
`);
    assert.equal(web.stage, "startup");
    assert.equal(web.reason, "host-exited");
    assert.equal(web.signal, "SIGTERM");
    assert.equal(web.exitCode, undefined);
  });

test("the persistent host definition and schema are hashed and staged with the entry", async t => {
  const { dir, root } = project(t);
  const { snapshot } = await import("../src/compat-artifact.mjs");
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  pkg.dependencies = { "@deepseek-ai/schemastery": "3.20.2-alpha.3" };
  mkdirSync(join(dir, "dslyx/vendor"), { recursive: true });
  const dest = join(root, "probe");
  for (const file of ["dslyx/definition.mjs", "dslyx/vendor/schema.mjs"])
    writeFileSync(join(dir, file), "export default 1;");
  const before = snapshot(dir, pkg, dest);
  for (const file of ["dslyx/definition.mjs", "dslyx/vendor/schema.mjs"]) {
    assert.equal(readFileSync(join(dest, file), "utf8"), "export default 1;");
    writeFileSync(join(dir, file), "export default 2;");
    assert.notEqual(snapshot(dir, pkg).sha256, before.sha256);
    writeFileSync(join(dir, file), "export default 1;");
  }
});
