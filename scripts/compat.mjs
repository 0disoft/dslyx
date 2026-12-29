import assert from "node:assert/strict";
import { contracts } from "../src/compat.mjs";
import { observe, checkLifecycle } from "./host-lifecycle.mjs";

const host = process.argv.slice(2);
assert.equal(host.length, 2, "Supply alpha.1 then rc.1 executable paths");
for (const kind of ["normal", "dispose"]) {
  const cells = await observe(host, kind);
  assert.deepEqual(cells.map((c) => c.version), [...contracts.keys()]);
  for (const cell of cells) {
    checkLifecycle(cell, kind);
    console.log(cell.version, cell.browser, cell.reason ?? cell.steps.slice(-4));
  }
}
