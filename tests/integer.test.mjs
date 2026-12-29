import { test } from "node:test";
import assert from "node:assert/strict";
import { transformSync } from "esbuild";
import Schema from "@deepseek-ai/schemastery";
import { z } from "zod";
import { planInteger } from "dslyx/integer";
import { createConfig } from "../src/schema.mjs";

const field = { id: "days", type: "number", integer: true, min: 1, max: 30, default: 7 };

async function compile(input, storage) {
  const plan = planInteger(input, storage);
  assert.equal(plan.status, "ready");
  const source = plan.source + "\nexport function leaf(Schema,z){return " + plan.schema + ";}";
  const { code } = transformSync(source, { loader: "ts", format: "esm" });
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

test("native constraints match createConfig for present integers and preserve each missing-value policy", async () => {
  for (const max of [30, 60]) {
    const input = { ...field, max };
    const generated = await compile(input, "schemastery-volatile");
    const optional = await compile(input, "zod-optional");
    assert.equal(generated.Setting.key, input.id);
    assert.deepEqual(
      [generated.Limits.min, generated.Limits.max, generated.Limits.initial],
      [1, max, 7],
    );
    assert.deepEqual(optional.field, { ...input, label: input.id });
    const config = Schema.object({ days: generated.leaf(Schema, z) });
    const reference = createConfig(Schema, [
      {
        id: "group",
        label: "group",
        items: [{ ...input, label: "days", binding: { key: "days", path: ["days"] } }],
      },
    ]);
    const doc = z.strictObject({ days: optional.leaf(Schema, z) });
    assert.deepEqual(doc.parse({}), {});
    assert.equal(config({}).days.get(), 7);
    assert.equal(reference({}).days.get(), 7);
    assert.equal(config({ days: null }).days.get(), 7);
    assert.equal(doc.safeParse({ days: null }).success, false);
    for (const days of [1, 7, max]) {
      assert.equal(config({ days }).days.get(), days);
      assert.equal(reference({ days }).days.get(), days);
      assert.deepEqual(doc.parse({ days }), { days });
    }
    for (const days of [0, max + 1, 2.5, "7", NaN, Infinity]) {
      assert.throws(() => config({ days }));
      assert.throws(() => reference({ days }));
      assert.equal(doc.safeParse({ days }).success, false);
    }
  }
});

test("manual review never returns snippets for ambiguous, lossy or unsupported constraints", () => {
  for (const storage of ["zod-optional", "schemastery-volatile"]) {
    for (const input of [
      null,
      [],
      {},
      z.int(),
      Schema.number(),
      ...[
        { id: "__proto__" },
        { id: 'a";' },
        { id: "nested.key" },
        { type: "text" },
        { integer: false },
        { min: 1.5 },
        { min: undefined },
        { max: 0 },
        { max: Infinity },
        { max: Number.MAX_SAFE_INTEGER + 1 },
        { default: 0 },
        { default: 31 },
        { default: 2.1 },
        { default: -0 },
        { nullable: true },
        { exclusiveMax: true },
        { step: 2 },
        { transform: () => 0 },
        { coerce: true },
        { validate: () => undefined },
      ].map((p) => ({ ...field, ...p })),
      {
        ...field,
        get min() {
          throw Error("getter evaluated");
        },
      },
    ]) {
      const result = planInteger(input, storage);
      assert.equal(result.status, "review");
      assert.ok(result.reason);
      assert.equal("source" in result || "schema" in result, false);
    }
  }
  assert.equal(planInteger(field, "zod").status, "review");
  // With a negative step origin, subtracting min can round a fraction to an integer.
  assert.equal(planInteger({ ...field, min: -1 }, "schemastery-volatile").status, "review");
  assert.equal(planInteger({ ...field, min: -1 }, "zod-optional").status, "ready");
});
