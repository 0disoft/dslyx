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
  assert.equal(editor.rebase(review, [keep, null]), false);
  assert.equal(
    editor.rebase(review, [keep, { ...discard, target: { ...b, namespace: "other" } }]),
    false,
  );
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

test("an unset acknowledgement cannot retire a draft after the row disappears", async (t) => {
  const form = callbackForm("store", { ...initial, user: base }, () => ({
    outcome: "applied",
    snapshot: { ...initial, revision: 2, value: { rulesById: { B: { limit: 10 } } } },
  }));
  const editor = make(form);
  t.after(editor.dispose);
  editor.unset(editor.target("screen-A"));
  assert.equal(await editor.save(), "unknown");
  assert.equal(editor.getSnapshot().changes.length, 1);
  assert.equal(editor.getSnapshot().review[0].canKeep, false);
});

test("a queued unset must review a new inherited default even under an unchanged override", async (t) => {
  const gate = Promise.withResolvers();
  const sent = [];
  const form = callbackForm("store", { ...initial, user: base }, (request) => {
    sent.push(request);
    return sent.length === 1 ? gate.promise : { outcome: "refused" };
  });
  const editor = createEditor({ fields, form, mode: "immediate" });
  t.after(editor.dispose);
  const pending = editor.set(editor.target("dot"), 42);
  await Promise.resolve();
  editor.unset(editor.target("screen-B"));
  const value = { ...base, "a.b": 42 };
  gate.resolve({
    outcome: "applied",
    snapshot: {
      ...initial,
      revision: 2,
      value,
      user: value,
      base: { ...base, rulesById: { ...base.rulesById, B: { limit: 27 } } },
    },
  });
  assert.equal(await pending, "applied");
  assert.equal(sent.length, 1);
  const state = editor.getSnapshot();
  assert.equal(state.conflict, true);
  assert.equal(state.review[0].kind, "inheritance");
  assert.equal(state.review[0].required, true);
  assert.equal(state.review[0].draft.value, 27);
});

test("legacy whole-draft confirmation rechecks silent revision changes", (t) => {
  let live = initial,
    notify;
  const editor = make(
    hostForm("store", {
      getSnapshot: () => live,
      subscribe(fn) {
        notify = fn;
        return () => {};
      },
      mutate: () => assert.fail(),
    }),
  );
  t.after(editor.dispose);
  const target = editor.target("dot");
  editor.set(target, 42);
  live = { ...initial, revision: 2 };
  notify();
  const review = editor.getSnapshot();
  live = { ...initial, revision: 3 };
  assert.equal(editor.rebase(review, [{ target, action: "keep" }]), false);
  assert.equal(editor.getSnapshot().currentRevision, 3);
  assert.equal(editor.read(target), 42);
});

test("disposing after dispatch cannot turn a lost acknowledgement into a refusal", async () => {
  const dispatched = Promise.withResolvers();
  const response = Promise.withResolvers();
  const stored = [];
  const form = callbackForm("store", initial, async ({ operations }) => {
    stored.push(operations[0].value);
    dispatched.resolve();
    return response.promise;
  });
  const editor = make(form);
  editor.set(editor.target("dot"), 42);
  const pending = editor.save();
  await dispatched.promise;
  editor.dispose();
  response.reject(Error("response lost after commit"));
  assert.equal(await pending, "unknown");
  assert.deepEqual(stored, [42]);
});

test("disposing before dispatch refuses the save without calling the writer", async () => {
  let writes = 0;
  const form = callbackForm("store", initial, async () => {
    writes++;
    return { outcome: "refused" };
  });
  const editor = make(form);
  editor.set(editor.target("dot"), 42);
  const pending = editor.save();
  editor.dispose();
  assert.equal(await pending, "refused");
  assert.equal(writes, 0);
});

test("lost acknowledgement and failed reload require review after reconnect", async (t) => {
  const raw = scenarioForm("normal", base);
  let offline = false;
  let reconnect;
  let writes = 0;
  const form = hostForm("store", {
    subscribe(notify) {
      reconnect = notify;
      return raw.subscribe(() => {
        if (!offline) notify();
      });
    },
    getSnapshot() {
      if (offline) throw Error("host unreachable");
      return raw.getSnapshot();
    },
    async mutate(ops, revision) {
      writes++;
      offline = true;
      await raw.mutate(ops, revision);
      throw Error("response lost");
    },
  });
  const editor = createEditor({ fields, form, mode: "immediate" });
  t.after(editor.dispose);
  const target = editor.target("dot");
  assert.equal(await editor.set(target, 42), "unknown");
  assert.equal(raw.getSnapshot().user["a.b"], 42);
  const failed = editor.getSnapshot();
  assert.equal(failed.status, "unavailable");
  assert.equal(failed.writable, false);
  assert.equal(failed.pending, false);
  assert.equal(failed.uncertain, true);
  assert.equal(failed.changes.length, 1);
  assert.equal(failed.changes[0].after, 42);
  assert.equal(await editor.save(), "unknown");

  offline = false;
  reconnect();
  const review = editor.getSnapshot();
  assert.equal(review.currentRevision, 2);
  assert.equal(review.conflict, true);
  assert.equal(review.canSave, false);
  assert.equal(review.review.length, 1);
  const [item] = review.review;
  assert.equal(item.required, true);
  assert.deepEqual(item.latest, { value: 42, explicit: true });
  assert.equal(await editor.save(), "unknown");
  assert.equal(editor.resolveReview(review, [{ item, action: "discard" }]), true);
  assert.equal(editor.getSnapshot().uncertain, false);
  assert.equal(editor.getSnapshot().changes.length, 0);
  assert.equal(editor.read(target), 42);
  assert.equal(writes, 1);
});

for (const flat of [false, true]) {
  test((flat ? "flat" : "addressed") + " callback keeps the newest revision on late success", async () => {
    const gate = Promise.withResolvers();
    let writes = 0;
    const write = () => {
      writes++;
      return gate.promise;
    };
    const form = flat ? flatCallbackForm(initial, write) : callbackForm("store", initial, write);
    const revisions = [];
    const unsubscribe = form.subscribe(() => revisions.push(form.getSnapshot().revision));
    const op = { op: "set", path: ["a.b"], value: 42 };
    const target = { namespace: "store", key: "literal" };
    const save = (revision) =>
      flat
        ? form.mutate([op], revision)
        : form.commit({ revision, operations: [{ ...op, target }] });
    const pending = save(1);
    const latest = { ...initial, revision: 3, value: { ...base, "a.b": 99 }, user: { "a.b": 99 } };
    assert.equal(form.accept(latest), true);
    const snapshot = { ...initial, revision: 2, value: { ...base, "a.b": 42 }, user: { "a.b": 42 } };
    gate.resolve(flat ? { ok: true, snapshot } : { outcome: "applied", snapshot });
    assert.equal(await pending, flat ? false : "unknown");
    assert.equal(form.getSnapshot(), latest);
    assert.equal(form.accept({ ...latest }), false);
    assert.equal(await save(2), flat ? false : "refused");
    unsubscribe();
    assert.equal(form.accept({ ...latest, revision: 4, writable: false }), true);
    assert.equal(await save(4), flat ? false : "refused");
    assert.deepEqual(revisions, [3]);
    assert.equal(writes, 1);
  });
}

test("late success after disposal updates the form without flushing queued immediate edits", async () => {
  const dispatched = Promise.withResolvers();
  const response = Promise.withResolvers();
  const writes = [];
  const form = callbackForm("store", initial, ({ revision, operations }) => {
    writes.push([revision, operations.map((op) => op.value)]);
    dispatched.resolve();
    return response.promise;
  });
  const editor = createEditor({ form, fields, mode: "immediate" });
  const target = editor.target("dot");
  const pending = editor.set(target, 42);
  await dispatched.promise;
  editor.set(target, 43);
  assert.equal(editor.read(target), 43);
  assert.equal(editor.getSnapshot().pending, true);
  editor.dispose();

  const user = { "a.b": 42 };
  response.resolve({
    outcome: "applied",
    snapshot: { ...initial, revision: 2, user, value: { ...base, ...user } },
  });
  assert.equal(await pending, "unknown");
  assert.deepEqual(writes, [[1, [42]]]);
  assert.equal(form.getSnapshot().revision, 2);
  assert.deepEqual(form.getSnapshot().user, user);
  const reopened = make(form);
  try {
    assert.equal(reopened.read(reopened.target("dot")), 42);
    assert.deepEqual(reopened.getSnapshot().changes, []);
  } finally {
    reopened.dispose();
  }
});

test("an unset queued on the field being saved must review a changed default", async (t) => {
  const dispatched = Promise.withResolvers();
  const response = Promise.withResolvers();
  const requests = [];
  const nextBase = { ...base, "a.b": 27 };
  const form = callbackForm("store", initial, (request) => {
    requests.push(request);
    if (requests.length === 1) {
      dispatched.resolve();
      return response.promise;
    }
    return {
      outcome: "applied",
      snapshot: { ...initial, revision: 3, base: nextBase, value: nextBase },
    };
  });
  const editor = createEditor({ fields, form, mode: "immediate" });
  t.after(editor.dispose);
  const target = editor.target("dot");
  const pending = editor.set(target, 42);
  await dispatched.promise;
  editor.unset(target);
  response.resolve({
    outcome: "applied",
    snapshot: {
      ...initial, revision: 2, base: nextBase, value: { ...base, "a.b": 42 }, user: { "a.b": 42 },
    },
  });
  assert.equal(await pending, "applied");
  const review = editor.getSnapshot();
  assert.equal(review.conflict, true);
  assert.equal(review.canSave, false);
  assert.equal(review.review.length, 1);
  const [item] = review.review;
  assert.equal(item.kind, "inheritance");
  assert.equal(item.required, true);
  assert.deepEqual(item.latest, { value: 42, explicit: true });
  assert.deepEqual(item.draft, { value: 27, explicit: false });
  assert.equal(await editor.save(), "refused");
  assert.equal(requests.length, 1);
  assert.equal(editor.resolveReview(review, [{ item, action: "keep" }]), true);
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(requests, [
    { revision: 1, operations: [{ op: "set", path: ["a.b"], target, value: 42 }] },
    { revision: 2, operations: [{ op: "unset", path: ["a.b"], target }] },
  ]);
  assert.equal(editor.read(target), 27);
});

test("snapshot projection reads nested own values without copying each path", async () => {
  const { project } = await import("../src/bindings.mjs");
  let copies = 0;
  const paths = ["limit", "missing", "empty"].map((key) => {
    const path = ["rules", "A", key];
    path.slice = (...args) => {
      copies++;
      return Array.prototype.slice.call(path, ...args);
    };
    return path;
  });
  const record = Object.assign(Object.create({ missing: 99 }), { limit: 10, empty: undefined });
  const columns = ["__proto__", "missing", "empty"].map((id, i) => ({
    id, binding: { path: paths[i] },
  }));
  const result = project({ rules: { A: record } }, columns);
  assert.deepEqual(result, { ["__proto__"]: 10, empty: undefined });
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.deepEqual(project({}, columns), {});
  assert.equal(copies, 0);
});

test("a failing editor cannot hide a read-only transition from another editor", (t) => {
  const form = callbackForm("store", initial, assert.fail);
  const first = make(form);
  const second = make(form);
  t.after(first.dispose);
  t.after(second.dispose);
  const failure = Error("subscriber failed");
  const release = first.subscribe(() => { throw failure; });
  const revisions = [];
  second.subscribe(() => revisions.push(second.getSnapshot().currentRevision));
  const next = { ...initial, revision: 2, writable: false, value: { ...base, "a.b": 42 } };
  assert.throws(() => form.accept(next), (error) => error === failure);
  assert.equal(form.getSnapshot(), next);
  assert.equal(second.getSnapshot().writable, false);
  assert.equal(second.read(second.target("dot")), 42);
  assert.equal(form.accept(next), false);
  assert.deepEqual(revisions, [2]);
  release();
  assert.equal(form.accept({ ...initial, revision: 3 }), true);
  assert.deepEqual(revisions, [2, 3]);
});

test("flat callbacks report every listener error after delivering the revision", () => {
  const form = flatCallbackForm(initial, assert.fail);
  const failures = [Error("first"), Error("second")];
  for (const failure of failures) form.subscribe(() => { throw failure; });
  const revisions = [];
  form.subscribe(() => revisions.push(form.getSnapshot().revision));
  assert.throws(() => form.accept({ ...initial, revision: 2 }), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, failures[0]);
    assert.deepEqual(error.errors, failures);
    return true;
  });
  assert.deepEqual(revisions, [2]);
});
