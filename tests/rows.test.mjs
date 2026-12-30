import test from "node:test";
import assert from "node:assert/strict";
import { createEditor, hostForm, callbackForm } from "dslyx/settings";
import { scenarioForm } from "../playground/sample.mjs";
import { createConfig } from "../src/schema.mjs";
import z from "@deepseek-ai/schemastery";

const weight = {
  id: "weight",
  label: "Weight",
  type: "number",
  min: 1,
  max: 99,
  default: 10,
  binding: { key: "limit", path: ["amount"] },
};
const group = {
  id: "rules",
  label: "Rules",
  repeat: { rows: "byId", order: "order" },
  items: [weight],
};
const base = { byId: {}, order: [] };
const setup = (form) => createEditor({ form, fields: [], groups: [group] });

test("repeated fields are typed and volatile only at the two storage roots", () => {
  const schema = createConfig(z, [group]);
  assert.deepEqual(schema({}).byId.get(), {});
  assert.deepEqual(schema({}).order.get(), []);
  assert.throws(() => schema({ byId: { A: { amount: 111 } } }), /amount/);
  assert.throws(() => createConfig(z, [group], { order: z.string() }), /collision/);
  assert.throws(
    () => createConfig(z, [{ ...group, repeat: { rows: "x", order: "x" } }]),
    /storage/,
  );
});

test("move, insert, validate, cancel, restore and delete by stable key in one revision", async () => {
  const raw = scenarioForm("normal", base);
  const requests = [];
  const form = hostForm("plugin", {
    ...raw,
    mutate(ops, revision) {
      requests.push([ops, revision]);
      return raw.mutate(ops, revision);
    },
  });
  let editor = setup(form);
  const a = editor.addRow("rules"),
    b = editor.addRow("rules");
  const first = editor.target("weight", a),
    second = editor.target("weight", b);
  editor.set(first, 101);
  editor.set(second, 24);
  editor.moveRow("rules", b, a);
  const c = editor.addRow("rules", a);
  assert.deepEqual(
    editor.rows("rules").map((r) => r.key),
    [b, c, a],
  );
  assert.equal(editor.getSnapshot().errors[editor.locate(first)], "range");
  assert.equal(await editor.save(), "refused");
  assert.equal(requests.length, 0);
  editor.set(first, 42);
  assert.equal(await editor.save(), "applied");
  assert.equal(requests.length, 1);
  assert.equal(requests[0][1], 1);
  editor.dispose();
  editor = setup(form);
  assert.equal(editor.read(first), 42);
  assert.equal(editor.read(second), 24);
  editor.removeRow("rules", a);
  editor.discard();
  assert.equal(editor.read(first), 42);
  editor.moveRow("rules", a, b);
  editor.removeRow("rules", c);
  editor.unset(second);
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(raw.getSnapshot().value.order, [a, b]);
  assert.equal(Object.hasOwn(raw.getSnapshot().value.byId, c), false);
  assert.equal(editor.read(second), 10);
  assert.equal(editor.read(first), 42);
  assert.ok(
    requests[1][0].some((op) => op.op === "unset" && op.path.join("/") === "byId/" + b + "/amount"),
  );
  assert.throws(() => editor.set(editor.target("weight", c), 21), /Inactive|Unknown/);
  editor.dispose();
});

test("inherited rows can be reordered and edited but never deleted", async () => {
  const raw = scenarioForm("normal", {
    byId: { A: { amount: 14 }, B: { amount: 18 } },
    order: ["A", "B"],
  });
  const editor = setup(hostForm("plugin", raw));
  assert.throws(() => editor.removeRow("rules", "A"), /inherited/);
  editor.moveRow("rules", "B", "A");
  editor.set(editor.target("weight", "A"), 20);
  assert.equal(await editor.save(), "applied");
  assert.throws(() => editor.removeRow("rules", "A"), /inherited/);
  editor.unset(editor.target("weight", "A"));
  assert.equal(await editor.save(), "applied");
  assert.equal(editor.read(editor.target("weight", "A")), 14);
  assert.equal(editor.read(editor.target("weight", "B")), 18);
  editor.dispose();
});

test("ambiguous or unkeyed orders disable writes", () => {
  for (const order of [["A", "A"], [], ["C"], [1], null]) {
    const editor = setup(
      hostForm("plugin", scenarioForm("normal", { order, byId: { A: { amount: 10 } } })),
    );
    assert.equal(editor.getSnapshot().writable, false);
    assert.throws(() => editor.addRow("rules"));
    editor.dispose();
  }
});

test("external deletion cannot be undone by a pending edit or stale ordering", async () => {
  let writes = 0;
  const value = { byId: { A: { amount: 10 }, B: { amount: 11 } }, order: ["A", "B"] };
  const initial = { status: "ready", revision: 1, writable: true, base, user: value, value };
  const form = callbackForm("plugin", initial, async () => {
    writes++;
    return { outcome: "refused" };
  });
  const editor = setup(form);
  const target = editor.target("weight", "A");
  editor.set(target, 20);
  const updated = { byId: { B: { amount: 11 } }, order: ["B"] };
  form.accept({ ...initial, value: updated, user: updated, revision: 2 });
  const state = editor.getSnapshot();
  assert.ok(state.conflict);
  editor.rebase(state, [{ target, action: "keep" }]);
  assert.equal(await editor.save(), "refused");
  assert.equal(writes, 0);
  assert.equal(editor.read(target), 20);
  editor.dispose();
});

test("cancelling a new row releases its controls without altering other drafts", async () => {
  const form = hostForm("plugin", scenarioForm("normal", base));
  const editor = setup(form);
  const before = editor.fields.size;
  const a = editor.addRow("rules");
  editor.set(editor.target("weight", a), 28);
  const b = editor.addRow("rules", a);
  editor.set(editor.target("weight", b), 123);
  editor.removeRow("rules", b);
  assert.equal(editor.fields.size, before + 1);
  assert.equal(editor.getSnapshot().canSave, true);
  assert.equal(editor.read(editor.target("weight", a)), 28);
  editor.discard();
  assert.equal(editor.fields.size, before);
  assert.deepEqual(editor.rows("rules"), []);
  assert.equal(await editor.save(), "refused");
  editor.dispose();
});

test("a staged order cannot overwrite a concurrent membership change", async () => {
  const form = hostForm(
    "plugin",
    scenarioForm("normal", { byId: { A: { amount: 10 }, B: { amount: 11 } }, order: ["A", "B"] }),
  );
  const a = setup(form),
    b = setup(form);
  a.moveRow("rules", "B", "A");
  const key = b.addRow("rules", "A");
  assert.equal(await b.save(), "applied");
  const review = a.getSnapshot();
  assert.equal(review.conflict, true);
  assert.equal(
    a.rebase(
      review,
      review.changes.map(({ target }) => ({ target, action: "keep" })),
    ),
    false,
  );
  assert.equal(await a.save(), "refused");
  a.discard();
  assert.deepEqual(
    a.rows("rules").map((r) => r.key),
    [key, "A", "B"],
  );
  a.dispose();
  b.dispose();
});

test("an observed deletion prevents reusing the same row key for a stale draft", async (t) => {
  const value = { order: ["A"], byId: { A: { amount: 10 } } };
  const initial = { status: "ready", revision: 1, writable: true, value, user: value, base };
  const form = callbackForm("store", initial, () => assert.fail("reused key sent"));
  const editor = setup(form);
  t.after(editor.dispose);
  editor.set(editor.target("weight", "A"), 23);
  form.accept({ ...initial, revision: 2, value: base, user: base });
  form.accept({ ...initial, revision: 3 });
  assert.equal(editor.getSnapshot().writable, false);
  assert.equal(await editor.save(), "refused");
  assert.equal(editor.getSnapshot().changes[0].after, 23);
});

test("fixed IDs cannot collide with generated cell, order or toolbar IDs at runtime", () => {
  for (const id of ["weight:A", "@order:rules", "@row:rules:A", "@add:rules"]) {
    const fixed = { ...weight, id, binding: { key: "fixed", path: ["fixed"] } };
    assert.throws(
      () => createConfig(z, [{ id: "other", label: "Other", items: [fixed] }, group]),
      /colli/i,
    );
  }
});

test("a literal field ID cannot substitute for a missing repeated target", (t) => {
  const fixed = { ...weight, id: "other:A", binding: { key: "fixed", path: ["fixed"] } };
  const editor = createEditor({
    form: hostForm("demo", scenarioForm("normal", { ...base, fixed: 10 })),
    fields: [fixed],
    groups: [group],
  });
  t.after(editor.dispose);
  assert.equal(editor.read(editor.target("other:A")), 10);
  assert.throws(() => editor.target("other", "A"), /Unknown repeated/);
  assert.equal(editor.getSnapshot().changes.length, 0);
});

test("without a UUID provider a row cannot be staged and the panel explains recovery", async (t) => {
  const { rowTools } = await import("../src/row-ui.mjs");
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const editor = setup(hostForm("demo", scenarioForm("normal", base)));
  t.after(editor.dispose);
  const crypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  try {
    Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true });
    assert.throws(() => editor.addRow("rules"), /localhost/);
    const store = { t: (key) => key, getSnapshot: () => ({ locale: "ko" }) };
    const html = renderToStaticMarkup(
      rowTools(React, editor, store, {
        category: group,
        item: { toolbar: { rows: [] } },
        controlId: "add",
      }),
    );
    assert.match(html, /disabled/);
    assert.match(html, /localhost 또는 HTTPS/);
    assert.equal(editor.getSnapshot().changes.length, 0);
  } finally {
    Object.defineProperty(globalThis, "crypto", crypto);
  }
});

test("invalid row snapshots keep older host revisions from reopening the editor", async (t) => {
  let notify;
  function snapshot(revision, key, order = [key]) {
    const value = { byId: { [key]: { amount: 42 } }, order };
    return { status: "ready", revision, writable: true, base, user: value, value };
  }
  let view = snapshot(1, "A");
  const editor = setup(
    hostForm("plugin", {
      getSnapshot: () => view,
      subscribe(listener) {
        notify = listener;
        return () => {};
      },
      mutate: async () => assert.fail("stale row write"),
    }),
  );
  t.after(editor.dispose);
  view = snapshot(3, "C", []);
  notify();
  const invalid = editor.getSnapshot();
  assert.equal(invalid.status, "invalid-rows");
  assert.equal(invalid.writable, false);
  view = snapshot(2, "B");
  notify();
  assert.equal(editor.getSnapshot(), invalid);
  assert.throws(() => editor.addRow("rules"), /unavailable/);
  assert.equal(await editor.save(), "refused");
  view = snapshot(4, "D");
  notify();
  assert.equal(editor.getSnapshot().writable, true);
  assert.deepEqual(editor.rows("rules"), [{ key: "D", removable: true }]);
  assert.equal(editor.read(editor.target("weight", "D")), 42);
});

test("retained host arrays stay readable while repeated settings reload", (t) => {
  const value = { byId: { A: { amount: 14 }, B: { amount: 18 } }, order: ["A", "B"] };
  let view = { status: "ready", revision: 1, writable: true, value, base: value, user: {} };
  let notify;
  const editor = setup(
    hostForm("plugin", {
      getSnapshot: () => view,
      subscribe(listener) {
        notify = listener;
        return () => {};
      },
      mutate: async () => assert.fail("reload must not write"),
    }),
  );
  t.after(editor.dispose);
  const keys = () => editor.rows("rules").map(({ key }) => key);
  for (const status of ["loading", "error"]) {
    view = { ...view, status, writable: false };
    notify();
    assert.deepEqual(keys(), ["A", "B"]);
    assert.equal(editor.read(editor.target("weight", "A")), 14);
    assert.equal(editor.getSnapshot().writable, false);
    assert.throws(() => editor.moveRow("rules", "A"), /unavailable/);
  }
  view = {
    ...view,
    status: "ready",
    revision: 2,
    writable: true,
    value: { ...value, order: ["B", "A"] },
  };
  notify();
  assert.deepEqual(keys(), ["B", "A"]);
  assert.equal(editor.getSnapshot().writable, true);
  assert.deepEqual(value.order, ["A", "B"]);
});

test("cell edits reuse the current order until a structural change", (t) => {
  const value = { byId: { A: { amount: 10 }, B: { amount: 11 } }, order: ["A", "B"] };
  const editor = setup(hostForm("plugin", scenarioForm("normal", value)));
  t.after(editor.dispose);
  const target = editor.target("weight", "A");
  const parse = JSON.parse;
  let reads = 0;
  const spy = t.mock.method(JSON, "parse", (text, reviver) => {
    if (text === '["A","B"]' || text === '["B","A"]') reads++;
    return parse(text, reviver);
  });
  try {
    function edit(order) {
      for (let i = 1; i <= 20; i++) {
        editor.set(target, i);
        assert.deepEqual(editor.rows("rules").map((r) => r.key), order);
      }
    }
    edit(["A", "B"]);
    editor.moveRow("rules", "B", "A");
    edit(["B", "A"]);
    editor.discard();
    edit(["A", "B"]);
    assert.ok(reads <= 2, "unchanged orders were parsed repeatedly");
  } finally {
    spy.mock.restore();
  }
});

test("drafts isolate override lists and same-revision host updates replace them", (t) => {
  const value = { byId: { A: { amount: 14 }, B: { amount: 18 } }, order: ["A", "B"] };
  const user = { byId: { A: value.byId.A } };
  const view = { status: "ready", writable: true, revision: 1, value, user, base: value };
  let notify;
  const editor = setup(hostForm("plugin", {
    getSnapshot: () => view,
    subscribe(fn) {
      notify = fn;
      return () => {};
    },
    mutate: assert.fail,
  }));
  t.after(editor.dispose);
  const a = editor.target("weight", "A");
  const b = editor.target("weight", "B");
  const first = editor.getSnapshot();
  assert.deepEqual(first.overrides, [editor.locate(a)]);
  editor.set(a, 15);
  const draft = editor.getSnapshot();
  assert.notEqual(draft.overrides, first.overrides);
  draft.overrides.length = 0;
  editor.set(a, 16);
  assert.deepEqual(editor.getSnapshot().overrides, [editor.locate(a)]);
  user.byId = { B: value.byId.B };
  notify();
  assert.deepEqual(editor.getSnapshot().overrides, [editor.locate(b)]);
  editor.discard();
  assert.deepEqual(editor.getSnapshot().overrides, [editor.locate(b)]);
  assert.deepEqual(first.overrides, [editor.locate(a)]);
});

test("cell saves scan the current order once and reject silent row replacement", async () => {
  const { bindForm } = await import("../src/addressed.mjs");
  const keys = Array.from({ length: 256 }, (_, i) => "r" + i);
  let reads = 0;
  const order = new Proxy(keys, {
    get(array, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) reads++;
      return Reflect.get(array, key, receiver);
    },
  });
  const byId = Object.fromEntries(keys.map((key) => [key, { amount: 10 }]));
  const value = { order, byId };
  const writes = [];
  const form = bindForm(hostForm("plugin", {
    getSnapshot: () => ({ status: "ready", writable: true, revision: 1, value, user: value, base }),
    mutate(ops) {
      writes.push(ops);
      return true;
    },
  }), [], [group]);
  form.getSnapshot();
  const ops = [{ op: "set", path: ["weight:r0"], value: 20 }];
  reads = 0;
  assert.equal(await form.mutate(ops, 1), "applied");
  assert.equal(reads, keys.length);
  keys[0] = "replacement";
  delete byId.r0;
  byId.replacement = { amount: 10 };
  assert.equal(await form.mutate(ops, 1), "refused");
  assert.deepEqual(writes, [[{ op: "set", path: ["byId", "r0", "amount"], value: 20 }]]);
});

test("multi-group saves scan edits linearly and check membership in the owning group", async () => {
  const { bindForm } = await import("../src/addressed.mjs");
  const value = {};
  const groups = Array.from({ length: 32 }, (_, i) => {
    const id = "g" + i;
    const repeat = { rows: id + "Rows", order: id + "Order" };
    value[repeat.rows] = { A: { amount: 10 }, B: { amount: 20 } };
    value[repeat.order] = ["A", "B"];
    return { ...group, id, repeat, items: [{ ...weight, id, binding: { key: id, path: ["amount"] } }] };
  });
  const writes = [];
  const form = bindForm(hostForm("plugin", {
    getSnapshot: () => ({ status: "ready", writable: true, revision: 1, value, user: value, base: {} }),
    mutate(ops) {
      writes.push(ops);
      return true;
    },
  }), [], groups);
  form.getSnapshot();
  let reads = 0;
  const edits = groups.map(({ id }) => ({
    op: "set", value: 30,
    get path() {
      reads++;
      return [id + ":A"];
    },
  }));
  assert.equal(await form.mutate(edits, 1), "applied");
  assert.ok(reads <= 4 * edits.length, "path reads: " + reads);
  assert.deepEqual(writes[0], groups.map(({ repeat }) => ({
    op: "set", path: [repeat.rows, "A", "amount"], value: 30,
  })));
  const remove = { op: "set", path: ["@order:g31"], value: '["B"]' };
  assert.equal(await form.mutate([...edits, remove], 1), "refused");
  assert.equal(writes.length, 1);
  assert.equal(await form.mutate([edits[0], remove], 1), "applied");
  assert.deepEqual(writes[1], [
    { op: "unset", path: ["g31Rows", "A"] },
    { op: "set", path: ["g31Order"], value: ["B"] },
    { op: "set", path: ["g0Rows", "A", "amount"], value: 30 },
  ]);
});

test("row moves project cells once and still reject silently invalidated orders", (t) => {
  let reads = 0;
  const value = {
    byId: { A: { get amount() { reads++; return 14; } }, B: { amount: 18 } },
    order: ["A", "B"],
  };
  const view = { status: "ready", revision: 1, writable: true, value, base, user: {} };
  const editor = setup(hostForm("plugin", {
    getSnapshot: () => view,
    subscribe: () => () => {},
    mutate: async () => assert.fail("row moves must stay local"),
  }));
  t.after(editor.dispose);
  reads = 0;
  editor.moveRow("rules", "A");
  assert.equal(reads, 1);
  assert.deepEqual(editor.rows("rules").map((row) => row.key), ["B", "A"]);
  assert.equal(editor.read(editor.target("weight", "A")), 14);
  value.order = ["A", "A"];
  assert.throws(() => editor.moveRow("rules", "B"), /Settings changed/);
  assert.equal(editor.getSnapshot().status, "invalid-rows");
  assert.equal(editor.getSnapshot().canSave, false);
});

test("registered row targets expire on discard and external copies follow their current keys", (t) => {
  const editor = setup(hostForm("plugin", scenarioForm("normal", base)));
  t.after(editor.dispose);
  const first = editor.target("weight", editor.addRow("rules"));
  const second = editor.target("weight", editor.addRow("rules"));
  const external = { ...first };
  assert.equal(editor.locate(external), editor.locate(first));
  external.row = second.row;
  assert.equal(editor.locate(external), editor.locate(second));
  assert.throws(() => editor.locate({ ...first, namespace: "other" }), /namespace/);
  editor.discard();
  assert.throws(() => editor.locate(first), /Unknown target/);
  assert.throws(() => editor.locate(external), /Unknown target/);
});
