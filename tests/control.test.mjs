import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingTitle } from "../scripts/control.mjs";
import { apply } from "../fixtures/host/index.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the negative control changes only the heading call in the pinned template", () => {
  const source = readFileSync("node_modules/create-dsh-kit/template/src/client/index.tsx", "utf8");
  const changed = missingTitle(source);
  assert.match(changed, /<h1[^>]*>\{t\("missing\.title"\)\}<\/h1>/);
  assert.equal(changed.replace("missing.title", "panel.title"), source);
  assert.equal(changed.match(/"panel.title":/g)?.length, 2);
});

test("ambiguous or absent title markers cannot silently produce a control", () => {
  assert.throws(() => missingTitle(""), /Expected one/);
  assert.throws(() => missingTitle('{t("panel.title")}'.repeat(2)), /Expected one/);
});

test("host-only fixture registers a disposable effect without browser services", t => {
  const dir = mkdtempSync(join(tmpdir(), "dslyx-"));
  const previous = process.env.DSLYX_TRACE;
  t.after(() => {
    if (previous === undefined) delete process.env.DSLYX_TRACE;
    else process.env.DSLYX_TRACE = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.DSLYX_TRACE = join(dir, "trace");
  let dispose;
  apply({ effect(fn) { dispose = fn(); } });
  dispose();
  assert.equal(readFileSync(process.env.DSLYX_TRACE, "utf8"), "load\ndispose\n");
});
