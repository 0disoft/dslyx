import assert from "node:assert/strict";
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compat, contracts } from "../src/compat.mjs";
const host = process.argv.slice(2);
assert.equal(host.length, 2, "Supply alpha.1 then rc.1 executable paths");
const options = { host, run: true, "trust-build": true };
const dir = mkdtempSync(join(tmpdir(), "dslyx-lifecycle-"));
try {
  cpSync("fixtures/settings", dir, { recursive: true });
  const target = join(dir, "client.js");
  const source = readFileSync(target, "utf8");
  const manifest = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  pkg.dsh.client.inject.push("@deepseek-ai/dsh-client-ui-conversation");
  writeFileSync(manifest, JSON.stringify(pkg));
  const multi = source.replace(
    "// @baseline-probe",
    `
    function Mark(){return h("span",null,"Test")}
    ctx.slots.inject("sidebar.panellist",()=>ctx.slots.register({name:"sidebar.panellist",id:"tools",label:()=>"Tools example"},Mark));
    ctx.slots.inject("main",()=>ctx.slots.register({name:"main",key:"tools"},Mark));
    ctx.slots.inject("conversation.input.right",()=>ctx.slots.register({name:"conversation.input.right",id:"tools"},Mark));
  `,
  );
  writeFileSync(target, multi);
  const result = await compat(dir, options);
  assert.deepEqual(
    result.cells.map((c) => c.version),
    [...contracts.keys()],
  );
  for (const cell of result.cells) {
    assert.equal(cell.status, "passed", JSON.stringify(cell));
    assert.equal(cell.slots.length, 4);
    for (const row of cell.slots) {
      assert.equal(row.visible, true);
      assert.deepEqual([row.count, row.afterDispose, row.afterReregister], [1, 0, 1]);
    }
    assert.deepEqual(cell.steps.slice(-4), ["register", "display", "dispose", "reregister"]);
    console.log(cell.version, cell.browser, cell.steps.slice(-4));
  }
  assert.equal(readFileSync(target, "utf8"), multi);
  writeFileSync(
    target,
    source.replace(
      "// @baseline-probe",
      'ctx.effect(()=>()=>{throw Error("synthetic cleanup error")});',
    ),
  );
  const failed = await compat(dir, options);
  for (const cell of failed.cells) {
    assert.equal(cell.status, "failed", JSON.stringify(cell));
    assert.equal(cell.stage, "dispose");
    assert.equal(cell.reason, "dispose-failed");
    console.log(cell.version, cell.reason);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
