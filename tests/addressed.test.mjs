import assert from "node:assert/strict";
import test from "node:test";
import z from "@deepseek-ai/schemastery";
import {
  callbackForm,
  createEditor,
  adaptFlatForm,
  flatCallbackForm,
  hostForm,
} from "dslyx/settings";
import { createConfig } from "../src/schema.mjs";
import { scenarioForm } from "../playground/sample.mjs";
import { validateCategories } from "../src/starter.mjs";

const rows = ["A", "B"].map((row) => ({
  id: "screen-" + row,
  label: "Rule " + row,
  type: "number",
  default: 10,
  min: 1,
  max: 100,
  binding: { key: "limit", row, path: ["rulesById", row, "limit"] },
}));
const fields = [
  ...rows,
  {
    id: "dot",
    label: "Literal",
    type: "number",
    default: 12,
    binding: { key: "literal", path: ["a.b"] },
  },
];
const cats = (items) => [{ id: "settings", label: "Settings", items }];
const base = { rulesById: { A: { limit: 10 }, B: { limit: 10 } }, "a.b": 12 };
const initial = { status: "ready", writable: true, value: base, user: {}, base, revision: 1 };
const make = (form) => createEditor({ fields, form });

test("nested host and mock distinguish explicit defaults, dotted keys and sibling inheritance", async () => {
  const Config = createConfig(z, cats(fields));
  assert.equal(Config({}).rulesById.A.limit.get(), 10);
  assert.throws(() => Config({ rulesById: { B: { limit: 101 } } }), /limit/);
  const raw = scenarioForm("normal", base);
  const editor = make(hostForm("store", raw));
  const a = editor.target("screen-A"),
    b = editor.target("screen-B");
  assert.deepEqual(a, { namespace: "store", key: "limit", row: "A" });
  assert.throws(() => editor.set({ ...b, namespace: "wrong" }, 9), /namespace/);
  assert.throws(() => editor.set("screen-A", 9), /namespace/);
  editor.set(a, 10);
  editor.set(b, 42);
  editor.set(editor.target("dot"), 36);
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(raw.getSnapshot().user, {
    rulesById: { A: { limit: 10 }, B: { limit: 42 } },
    "a.b": 36,
  });
  editor.unset(a);
  const change = editor.getSnapshot().changes[0];
  assert.equal(change.initial, 10);
  assert.equal(change.overridden, true);
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(raw.getSnapshot().value, {
    rulesById: { A: { limit: 10 }, B: { limit: 42 } },
    "a.b": 36,
  });
  assert.equal(Object.hasOwn(raw.getSnapshot().user.rulesById.A, "limit"), false);
  assert.equal(editor.read(b), 42);
  editor.dispose();
});

test("reject ambiguous paths, reserved segments, repeated targets and invalid toggle references", () => {
  for (const binding of [
    { key: "other", path: ["rulesById"] },
    { key: "other", path: ["rulesById", "A", "limit"] },
    { key: "other", path: ["__proto__", "x"] },
    { key: "limit", row: "B", path: ["rulesById", "A", "limit"] },
    { key: "limit", row: "A", path: ["x", "A", "y"] },
    { key: "other", path: [] },
  ])
    assert.throws(
      () => createConfig(z, cats([rows[0], { ...rows[1], binding }])),
      /storage path|target/,
    );
  const toggle = {
    id: "visible",
    label: "Show",
    type: "toggle",
    default: true,
    binding: { key: "enabled", path: ["on"] },
  };
  assert.equal(
    validateCategories(cats([toggle, { ...rows[0], when: { key: "enabled" } }]))[0].items[1].when,
    "visible",
  );
  assert.throws(
    () => validateCategories(cats([toggle, { ...rows[0], when: "visible" }])),
    /toggle/,
  );
});

test("review is revision and draft specific, and only selected targets reach the callback", async () => {
  const calls = [];
  const form = callbackForm("store", initial, async (req) => {
    calls.push(req);
    return {
      outcome: "applied",
      snapshot: {
        ...initial,
        revision: 3,
        user: { rulesById: { A: { limit: 42 }, B: { limit: 24 } } },
        value: { ...base, rulesById: { A: { limit: 42 }, B: { limit: 24 } } },
      },
    };
  });
  const editor = make(form);
  const a = editor.target("screen-A"),
    b = editor.target("screen-B");
  editor.set(a, 42);
  editor.set(b, 17);
  const old = editor.getSnapshot();
  form.accept({
    ...initial,
    revision: 2,
    value: { ...base, rulesById: { A: { limit: 10 }, B: { limit: 24 } } },
    user: { rulesById: { B: { limit: 24 } } },
  });
  const keep = { target: a, action: "keep" },
    discard = { target: b, action: "discard" };
  const review = editor.getSnapshot();
  assert.equal(review.changes[1].initial, 10);
  assert.equal(review.changes[1].before, 24);
  assert.equal(editor.rebase(old, [keep, discard]), false);
  assert.equal(editor.rebase(review, [keep]), false);
  assert.equal(editor.rebase(review, [keep, keep]), false);
  editor.set(b, 18);
  assert.equal(editor.rebase(review, [keep, discard]), false);
  assert.equal(await editor.save(), "refused");
  assert.equal(calls.length, 0);
  assert.equal(editor.rebase(editor.getSnapshot(), [keep, discard]), true);
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(calls, [
    {
      revision: 2,
      operations: [{ op: "set", target: a, path: ["rulesById", "A", "limit"], value: 42 }],
    },
  ]);
  assert.equal(editor.read(b), 24);
  editor.dispose();
});

test("unknown outcome remains unconfirmed even when a later read matches; no retry on notification", async () => {
  let writes = 0;
  const form = callbackForm("store", initial, async () => {
    writes++;
    form.accept({ ...initial, revision: 2, value: { ...base, "a.b": 42 }, user: { "a.b": 42 } });
    throw Error("timeout");
  });
  const editor = createEditor({ fields, form, mode: "immediate" });
  const target = editor.target("dot");
  assert.equal(await editor.set(target, 42), "unknown");
  assert.equal(editor.getSnapshot().uncertain, true);
  assert.equal(editor.getSnapshot().changes.length, 1);
  assert.equal(await editor.save(), "unknown");
  assert.equal(writes, 1);
  assert.equal(editor.rebase(editor.getSnapshot(), [{ target, action: "discard" }]), true);
  assert.equal(editor.getSnapshot().changes.length, 0);
  editor.dispose();
});

test("flat callback migration forbids nested targets before dispatch", async () => {
  const flat = flatCallbackForm(initial, async (ops, rev) => {
    assert.deepEqual(ops, [{ op: "set", value: 42, path: ["a.b"] }]);
    return {
      ok: true,
      snapshot: {
        ...initial,
        revision: rev + 1,
        user: { "a.b": 42 },
        value: { ...base, "a.b": 42 },
      },
    };
  });
  const form = adaptFlatForm("store", flat);
  assert.throws(() => make(form), /Flat adapter/);
  const editor = createEditor({ form, fields: fields.slice(-1) });
  editor.set(editor.target("dot"), 42);
  assert.equal(await editor.save(), "applied");
  editor.dispose();
});

test("in-flight edits keep their own baseline and cannot reuse an old acknowledgement", async () => {
  const gate = Promise.withResolvers();
  const requests = [];
  const form = callbackForm("store", initial, async (request) => {
    requests.push(request);
    return gate.promise;
  });
  const editor = createEditor({ form, fields, mode: "immediate" });
  const a = editor.target("screen-A"),
    b = editor.target("screen-B");
  const pending = editor.set(a, 42);
  await Promise.resolve();
  assert.equal(pending, editor.save());
  editor.set(a, 43);
  editor.set(b, 55);
  const user = { rulesById: { A: { limit: 42 }, B: { limit: 24 } } };
  gate.resolve({
    outcome: "applied",
    snapshot: { ...initial, revision: 2, user, value: { ...base, ...user } },
  });
  assert.equal(await pending, "applied");
  assert.equal(requests.length, 1);
  assert.equal(form.accept(initial), false);
  assert.equal(editor.getSnapshot().conflict, true);
  assert.deepEqual(
    editor.getSnapshot().changes.map((c) => [c.target.row, c.initial, c.before, c.after]),
    [
      ["A", 42, 42, 43],
      ["B", 10, 24, 55],
    ],
  );
  assert.equal(await editor.save(), "refused");
  editor.dispose();
});

test("a disappeared row is never recreated by retaining a draft", async () => {
  let writes = 0;
  const form = callbackForm("store", initial, async () => {
    writes++;
    return { outcome: "applied" };
  });
  const editor = make(form);
  const target = editor.target("screen-A");
  editor.set(target, 42);
  form.accept({ ...initial, revision: 2, value: { rulesById: { B: { limit: 10 } } } });
  assert.equal(editor.rebase(editor.getSnapshot(), [{ target, action: "keep" }]), true);
  assert.equal(await editor.save(), "refused");
  assert.equal(editor.read(target), 42);
  assert.equal(writes, 0);
  editor.dispose();
});
