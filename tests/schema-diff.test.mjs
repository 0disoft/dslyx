import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  cpSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { schemaDiff } from "../src/schema-diff.mjs";
import { scaffold } from "../src/scaffold.mjs";

function root(t) {
  const dir = mkdtempSync(join(tmpdir(), "schema-diff-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const number = {
  id: "limit",
  label: "Limit",
  binding: { key: "limit", path: ["limit"] },
  type: "number",
  default: 4,
  min: -2,
  max: 10,
};
const text = {
  id: "title",
  label: "Title",
  binding: { key: "title", path: ["title"] },
  type: "text",
  default: "hello",
  maxLength: 10,
};
const select = {
  ...text,
  type: "select",
  default: "a",
  options: [
    { value: "a", label: "Alpha" },
    { value: "b", label: "Beta" },
  ],
};
const fields = (...items) => [{ id: "general", label: "General", items }];
const repeat = (rows = "rules", order = "sequence", ...items) => [
  { ...fields(...(items.length ? items : [number]))[0], repeat: { rows, order } },
];
const def = (categories, ns = "demo") =>
  "export const namespace=" +
  JSON.stringify(ns) +
  ";export const categories=" +
  JSON.stringify(categories) +
  ";";
function pair(t, before, after) {
  const dir = root(t);
  const a = join(dir, "before.mjs"),
    b = join(dir, "after.mjs");
  writeFileSync(a, typeof before === "string" ? before : def(before));
  writeFileSync(b, typeof after === "string" ? after : def(after));
  return schemaDiff(a, b);
}
const change = (patch) => fields({ ...number, ...patch });
const binding = (patch) => change({ binding: { ...number.binding, ...patch } });
const fixed = (row) => binding({ row, path: ["rules", row, "limit"] });
for (const [name, a, b, status, code] of [
  ["no change", fields(number), fields(number), "unchanged"],
  ["title", fields(number), change({ label: "한도" }), "display", "field-presentation"],
  ["control ID", fields(number), change({ id: "newLimit" }), "display", "field-presentation"],
  ["order", fields(text, number), fields(number, text), "display", "layout-changed"],
  [
    "messages",
    def(fields(text)) + 'export const messages={ko:{a:"가"}}',
    def(fields(text)) + 'export const messages={ko:{a:"나"}}',
    "display",
    "translations-changed",
  ],
  ["namespace", def(fields(text)), def(fields(text), "other"), "high", "namespace-changed"],
  ["dot segment", binding({ path: ["a.b"] }), binding({ path: ["a", "b"] }), "high", "path-moved"],
  ["key", fields(number), binding({ key: "count" }), "high", "key-changed"],
  ["delete", fields(number, text), fields(text), "high", "field-removed"],
  ["add", fields(text), fields(number, text), "compatible", "field-added"],
  ["type", fields(number), change({ type: "toggle", default: true }), "high", "type-changed"],
  [
    "choice removed",
    fields(select),
    fields({ ...select, options: select.options.slice(0, 1) }),
    "high",
    "options-removed",
  ],
  [
    "choice added",
    fields(select),
    fields({ ...select, options: [...select.options, { value: "c", label: "C" }] }),
    "compatible",
    "options-added",
  ],
  [
    "choice order",
    fields(select),
    fields({ ...select, options: select.options.toReversed() }),
    "display",
    "option-presentation",
  ],
  ["increase min", fields(number), change({ min: 0 }), "high", "range-narrowed"],
  ["decrease max", fields(number), change({ max: 9 }), "high", "range-narrowed"],
  ["drop limit", fields(number), change({ max: undefined }), "compatible", "range-widened"],
  ["integer only", fields(number), change({ integer: true }), "high", "range-narrowed"],
  ["allow decimals", change({ integer: true }), fields(number), "compatible", "range-widened"],
  [
    "same integer set",
    change({ integer: true, min: -2.4 }),
    change({ integer: true, min: -2.1 }),
    "unchanged",
  ],
  [
    "single value",
    change({ min: 4, max: 4 }),
    change({ min: 4, max: 4, integer: true }),
    "unchanged",
  ],
  [
    "a single fractional value is lost even when integer bounds expand",
    change({ min: 0.5, max: 0.5, default: 0.5 }),
    change({ min: 0, max: 1, integer: true, default: 1 }),
    "high",
    "range-narrowed",
  ],
  [
    "integer flag cannot narrow a range above the last representable fraction",
    change({ min: 2 ** 52, max: 2 ** 52 + 1, default: 2 ** 52 }),
    change({ min: 2 ** 52, max: 2 ** 52 + 1, default: 2 ** 52, integer: true }),
    "unchanged",
  ],
  [
    "removing integer flag cannot widen a range below the first representable fraction",
    change({ min: -(2 ** 52) - 1, max: -(2 ** 52), default: -(2 ** 52), integer: true }),
    change({ min: -(2 ** 52) - 1, max: -(2 ** 52), default: -(2 ** 52) }),
    "unchanged",
  ],
  [
    "the half step immediately below 2^52 is lost",
    change({ min: 2 ** 52 - 1, max: 2 ** 52, default: 2 ** 52 }),
    change({ min: 2 ** 52 - 1, max: 2 ** 52, default: 2 ** 52, integer: true }),
    "high",
    "range-narrowed",
  ],
  ["shorter text", fields(text), fields({ ...text, maxLength: 5 }), "high", "length-narrowed"],
  ["longer text", fields(text), fields({ ...text, maxLength: 12 }), "compatible", "length-widened"],
  ["require nonblank", fields(text), fields({ ...text, required: true }), "high", "text-required"],
  [
    "permit blank",
    fields({ ...text, required: true }),
    fields(text),
    "compatible",
    "text-optional",
  ],
  ["fixed row", fixed("A"), fixed("B"), "high", "row-key-changed"],
  ["repeat mode", fields(number), repeat(), "high", "row-mode-changed"],
  ["row dictionary", repeat(), repeat("rowsV2"), "high", "row-storage-changed"],
  ["order key", repeat(), repeat("rules", "orderV2"), "high", "row-order-changed"],
  [
    "column reorder",
    repeat("rules", "seq", text, number),
    repeat("rules", "seq", number, text),
    "display",
    "layout-changed",
  ],
  [
    "repeat default",
    repeat(),
    repeat("rules", "sequence", { ...number, default: 8 }),
    "inherited",
    "default-changed",
  ],
  [
    "host-only literal",
    fields(text),
    def(fields(text)) + "const hostOnly={token: z.string()};",
    "review",
  ],
  ["opaque categories", fields(text), "export const categories=load();", "review"],
  [
    "custom validator",
    fields(text),
    def(fields(text)).replace('"maxLength":10', "validate: () => true"),
    "review",
  ],
]) {
  test("schema diff: " + name, (t) => {
    const r = pair(t, a, b);
    assert.equal(r.status, status, JSON.stringify(r));
    if (code)
      assert.ok(
        r.changes.some((c) => c.code === code),
        JSON.stringify(r),
      );
    if (status === "review") assert.equal(r.counts.high, 0);
  });
}
test("explicit and inherited changes have separate effects without exposing defaults", (t) => {
  const r = pair(t, fields(text), fields({ ...text, default: "private" }));
  assert.equal(r.status, "inherited");
  assert.equal(r.changes[0].explicit, "unchanged-by-default");
  assert.equal(r.changes[0].inherited, "uses-new-default");
  assert.ok(!JSON.stringify(r).includes("private"));
});
test("similar spelling is not continuity", (t) => {
  const r = pair(
    t,
    fields(number),
    change({ id: "limits", binding: { key: "limits", path: ["limits"] } }),
  );
  assert.deepEqual(
    r.changes.map((c) => c.code),
    ["field-removed", "field-added"],
  );
});
test("fixed row reordering preserves exact targets", (t) => {
  const a = { ...fixed("A")[0].items[0], id: "a" };
  const b = { ...fixed("B")[0].items[0], id: "b" };
  assert.equal(pair(t, fields(a, b), fields(b, a)).status, "display");
});
test("invalid paths, defaults and repeat collisions use the existing validators", (t) => {
  for (const [categories, re] of [
    [binding({ path: ["__proto__"] }), /storage path/],
    [change({ default: 22 }), /Invalid default/],
    [change({ integer: "false" }), /Invalid integer flag for limit/],
    [change({ required: true }), /Invalid required flag for limit/],
    [repeat("rules", "rules"), /row storage/],
  ]) {
    assert.throws(() => pair(t, fields(number), categories), re);
  }
});
test("ESM aliases are read statically, cycles and calls require review", (t) => {
  const dir = root(t);
  const a = join(dir, "a.ts"),
    b = join(dir, "b.ts");
  const marker = join(dir, "executed");
  writeFileSync(
    a,
    'import {writeFileSync} from "node:fs";writeFileSync(' +
      JSON.stringify(marker) +
      ',"bad");' +
      def(fields(number)),
  );
  writeFileSync(b, 'export {categories,namespace} from "./a.ts";');
  assert.equal(schemaDiff(a, b).status, "unchanged");
  assert.ok(!existsSync(marker));
  writeFileSync(b, 'export {categories} from "./b.ts";');
  assert.equal(schemaDiff(a, b).status, "review");
  assert.ok(!existsSync(marker));
});
test("project compares mount namespace and host-only schemas without touching files", async (t) => {
  const dir = root(t),
    a = join(dir, "dsh-example"),
    b = join(dir, "candidate");
  await scaffold("create", a, "settings", true);
  cpSync(a, b, { recursive: true });
  assert.equal(schemaDiff(a, b).status, "unchanged");
  const edit = (relative, from, to) => {
    const file = join(b, relative);
    writeFileSync(file, readFileSync(file, "utf8").replace(from, to));
  };
  edit("client.mjs", "React, name);", 'React, name, "new-storage");');
  edit("index.js", "const hostOnly = {};", "const hostOnly = {secret:z.string()};");
  const snapshot = () =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => [e.name, readFileSync(join(e.parentPath, e.name))]);
  const before = snapshot();
  const r = schemaDiff(a, b);
  assert.equal(r.status, "high");
  assert.equal(r.changes[0].code, "namespace-changed");
  assert.ok(r.review.some((i) => i.code === "host-only"));
  assert.ok(r.review.some((i) => i.code === "namespace-mismatch"));
  const run = spawnSync(process.execPath, ["bin/dslyx.mjs", "schema", "diff", a, b, "--json"], {
    encoding: "utf8",
  });
  assert.equal(run.status, 1);
  assert.deepEqual(JSON.parse(run.stdout), r);
  assert.deepEqual(snapshot(), before);
});

test("a dynamic validator cannot hide a known path move", (t) => {
  const r = pair(
    t,
    fields(number),
    def(binding({ path: ["moved"] })).replace('"min":-2', "validate: check, min:-2"),
  );
  assert.equal(r.status, "high");
  assert.equal(r.changes[0].code, "path-moved");
  assert.ok(r.review.some((item) => item.code === "dynamic-expression"));
});
test("mutated static arrays require review without executing mutations", (t) => {
  const r = pair(t, fields(number), def(fields(number)) + "categories[0].items.pop();");
  assert.equal(r.status, "review");
  assert.ok(r.review.some((item) => item.code === "mutated-definition"));
  assert.equal(r.changes.length, 0);
});

test("updates through expressions and nested aliases cannot certify unchanged limits", (t) => {
  for (const operation of [
    "--categories[0].items[0].max;",
    "(categories[0].items[0]).min++;",
    "const item=categories[0].items[0]; item.max=6;",
    'categories[0].items["pop"]();',
  ]) {
    const report = pair(t, fields(number), def(fields(number)) + operation);
    assert.equal(report.status, "review", operation);
    assert.ok(report.review.some((r) => r.code === "mutated-definition"));
  }
  const separate = pair(
    t,
    fields(number),
    def(fields(number)) + "function f(categories){categories[0].max++}",
  );
  assert.equal(separate.status, "unchanged");
});
test("a populated hostOnly object needs review without masking a known constraint change", (t) => {
  const report = pair(
    t,
    fields(number),
    def(change({ max: 6 })) + "const hostOnly={};hostOnly.token=z.string();",
  );
  assert.equal(report.status, "high");
  assert.ok(report.review.some((r) => r.code === "host-only"));
  assert.ok(report.changes.some((r) => r.code === "range-narrowed"));
});

test("CLI preserves both storage risk and inheritance changes on the same field", (t) => {
  const dir = root(t);
  const before = join(dir, "before.mjs");
  const after = join(dir, "after.mjs");
  const source = readFileSync("templates/definition.mjs", "utf8");
  writeFileSync(before, source);
  writeFileSync(after, source.replace("max: 100", "max: 20").replace("default: 10", "default: 20"));
  const cli = spawnSync(
    process.execPath,
    ["bin/dslyx.mjs", "schema", "diff", before, after, "--json"],
    { encoding: "utf8" },
  );
  assert.equal(cli.status, 1, cli.stderr);
  const addr = { id: "limit", key: "limit", path: ["limit"] };
  assert.deepEqual(JSON.parse(cli.stdout), {
    status: "high",
    counts: { high: 1, inherited: 1, compatible: 0, display: 0, review: 0 },
    changes: [
      {
        risk: "high",
        code: "range-narrowed",
        before: addr,
        after: addr,
        from: { min: 1, max: 100, integer: true },
        to: { min: 1, max: 20, integer: true },
      },
      {
        risk: "inherited",
        code: "default-changed",
        before: addr,
        after: addr,
        explicit: "unchanged-by-default",
        inherited: "uses-new-default",
      },
    ],
    review: [],
  });
});
