import assert from "node:assert/strict";
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compat } from "../src/compat.mjs";

export async function observe(host, kind) {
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

    const code = kind === "dispose" ? 'ctx.effect(()=>()=>{throw Error("synthetic cleanup error")});'
      : 'ctx.effect(()=>{throw Error("synthetic registration error")});';
    const input = kind === "normal" ? multi : source.replace("// @baseline-probe", code);
    writeFileSync(target, input);
    const { cells } = await compat(dir, options);
    assert.equal(readFileSync(target, "utf8"), input);
    return cells;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function checkLifecycle(cell, kind) {
  if (kind === "normal") {
    assert.equal(cell.status, "passed", JSON.stringify(cell));
    assert.equal(cell.slots.length, 4);
    for (const row of cell.slots) {
      assert.equal(row.visible, true);
      assert.deepEqual([row.count, row.afterDispose, row.afterReregister], [1, 0, 1]);
    }
    assert.deepEqual(cell.steps.slice(-4), ["register", "display", "dispose", "reregister"]);
  } else if (kind === "dispose") {
    assert.equal(cell.status, "failed", JSON.stringify(cell));
    assert.equal(cell.stage, "dispose");
    assert.equal(cell.reason, "dispose-failed");
  } else {
    assert.equal(cell.status, "failed");
    assert.equal(cell.stage, "register");
    assert.equal(cell.reason, "not-observed");
  }
}
