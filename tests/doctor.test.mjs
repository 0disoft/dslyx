import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { doctor } from "../src/doctor.mjs";
import { scaffold } from "../src/scaffold.mjs";

function temp(t) {
  const root = mkdtempSync(join(tmpdir(), "dslyx-doctor-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function snapshot(dir) {
  return readdirSync(dir, { recursive: true })
    .sort()
    .map((f) => {
      const file = join(dir, f);
      return [f, statSync(file).isFile() ? readFileSync(file) : null];
    });
}
function cli(dir, code) {
  const result = spawnSync(process.execPath, ["bin/dslyx.mjs", "doctor", dir, "--json"], {
    encoding: "utf8",
  });
  assert.equal(result.status, code, result.stderr + result.stdout);
  return JSON.parse(result.stdout);
}
for (const format of ["esm", "dsh-kit"])
  test(format + " doctor distinguishes unmounted and linked panels without writing", async (t) => {
    const dir = temp(t);
    const kit = format === "dsh-kit";
    const entry = kit ? "src/client/index.tsx" : "client.mjs";
    const path = join(dir, entry);
    const pkg = join(dir, "package.json");
    const meta = { type: "module", name: "dsh-test", dsh: { client: { platform: "web" } } };
    writeFileSync(pkg, JSON.stringify(meta));
    mkdirSync(dirname(path), { recursive: true });
    if (kit) {
      writeFileSync(
        join(dir, "tsdown.config.ts"),
        "export default [{entry:{client:'src/client/index.tsx'}}]",
      );
      mkdirSync(join(dir, "src/shared"));
      writeFileSync(join(dir, "src/shared/constants.ts"), 'export const NAME="dsh-test";');
    }
    const start = kit ? 'import {NAME} from "../shared/constants.ts";' : 'const NAME="dsh-test";';
    const src =
      start +
      `
throw Error("diagnostics must not execute code");
export const inject=["slots","locale"];
export function apply(ctx){
  ctx.slots.register({name:"sidebar.panellist",id:NAME},Icon);
  // ctx.slots.register({name:"settings.section",id:NAME}, Panel);
}`;
    writeFileSync(path, src);
    const original = snapshot(dir);
    const ready = cli(dir, 0);
    assert.equal(ready.status, "ready");
    assert.equal(ready.format, format);
    assert.equal(ready.entry, entry);
    assert.deepEqual(ready.sidebar, [{ id: meta.name }]);
    const spec = (kit ? "../../" : "./") + "dslyx/settings.mjs";
    assert.ok(ready.next.some((l) => l.includes(spec)));
    await scaffold("add", dir, "settings", false);
    assert.deepEqual(snapshot(dir), original);
    await scaffold("add", dir, "settings", true);
    const added = snapshot(dir);
    assert.equal(cli(dir, 1).status, "missing");
    assert.equal((await scaffold("add", dir, "settings", true)).written, 0);
    assert.deepEqual(snapshot(dir), added);
    const call = "attach(ctx, React, NAME);";
    const linked =
      `import {mount as attach} from "${spec}";\n` +
      src.replace("apply(ctx){", "apply(ctx){" + call);
    writeFileSync(path, linked);
    assert.ok(doctor(dir).issues.some((l) => l.includes("dsh.client.inject")));
    meta.dsh.client.inject = ["@deepseek-ai/dsh-client-ui-settings"];
    writeFileSync(pkg, JSON.stringify(meta));
    const after = snapshot(dir);
    const report = cli(dir, 0);
    assert.equal(report.status, "connected");
    assert.equal(report.storage, "demo");
    assert.equal(report.settings[0].id, "dsh-test");
    assert.ok(!report.next.some((l) => l.includes("mount(")));
    assert.equal((await scaffold("add", dir, "settings", true)).written, 0);
    assert.deepEqual(snapshot(dir), after);
    writeFileSync(path, linked.replace(call, call + call));
    assert.equal(doctor(dir).status, "conflict");
    writeFileSync(path, linked.replace(call, "if(enabled) " + call));
    assert.equal(doctor(dir).status, "unknown");
    writeFileSync(
      path,
      linked.replace(call, 'ctx.slots.register({name:"sidebar.panellist",id:NAME},Icon);' + call),
    );
    assert.equal(doctor(dir).status, "conflict");
  });
test("persistent template needs client services, host Config and matching form ID", async (t) => {
  const dir = join(temp(t), "dsh-test");
  await scaffold("create", dir, "settings", true);
  assert.equal(doctor(dir).storage, "wired");
  const client = join(dir, "client.mjs");
  const src = readFileSync(client, "utf8");
  writeFileSync(client, src.replace(', "configForms"', ""));
  assert.equal(doctor(dir).status, "missing");
  assert.equal(doctor(dir).storage, "unknown");
  writeFileSync(client, src.replace("mount(ctx, React, name)", 'mount(ctx, React, "other")'));
  assert.ok(doctor(dir).issues.some((l) => l.includes("ConfigForm ID")));
  writeFileSync(
    client,
    src.replace("mount(ctx, React, name)", 'mount(ctx, React, "screen", name)'),
  );
  assert.equal(doctor(dir).storage, "wired");
  assert.deepEqual(doctor(dir).forms, ["dsh-test"]);
  writeFileSync(client, src);
  writeFileSync(join(dir, "index.js"), "export function apply(){}");
  assert.equal(doctor(dir).status, "missing");
});
test("ambiguous, dynamic and linked entries never produce a second mount suggestion", (t) => {
  const dir = temp(t);
  assert.ok(cli(dir, 2).error);
  writeFileSync(join(dir, "package.json"), '{"name":"dsh-test","type":"module"}');
  writeFileSync(join(dir, "client.js"), "export function apply(ctx){register(ctx)}");
  for (const name of ["client.js", "client.mjs"]) {
    if (name === "client.mjs") writeFileSync(join(dir, name), "export function apply(ctx){}");
    assert.equal(doctor(dir).status, "unknown");
    assert.ok(!doctor(dir).next.some((l) => l.includes("mount(")));
  }
  rmSync(join(dir, "client.js"));
  rmSync(join(dir, "client.mjs"));
  const other = temp(t);
  writeFileSync(join(other, "client.js"), "export function apply(ctx){}");
  symlinkSync(other, join(dir, "src"), "junction");
  assert.equal(doctor(dir).entry, null);
});

test("native form identity is independent of the section and sidebar IDs", (t) => {
  const dir = temp(t);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "dsh-one",
      type: "module",
      dsh: { client: { inject: ["@deepseek-ai/dsh-client-ui-settings"] } },
    }),
  );
  writeFileSync(
    join(dir, "client.js"),
    `
    import {registerSurfaces} from "dslyx/host";
    export const inject=["slots","configForms"];
    export function apply(ctx){
      const form=ctx.configForms.get("host-row");
      registerSurfaces(ctx,{id:"dsh-one",sidebar:{icon,view},settings:Panel});
    }`,
  );
  const report = doctor(dir);
  assert.equal(report.status, "connected");
  assert.deepEqual(report.forms, ["host-row"]);
  assert.deepEqual(report.settings, [{ id: "dsh-one" }]);
  assert.deepEqual(report.sidebar, report.settings);
  assert.equal(report.storage, "unknown");
});
