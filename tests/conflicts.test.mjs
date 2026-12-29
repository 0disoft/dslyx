import test from "node:test";
import assert from "node:assert/strict";
import { createEditor, hostForm, callbackForm } from "dslyx/settings";
import { scenarioForm } from "../playground/sample.mjs";
import { createFormUI } from "dslyx/react";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const number = (id) => ({
  id,
  label: id,
  type: "number",
  default: 10,
  binding: { key: id, path: [id] },
});
const fields = [number("limit"), number("budget")];
const groups = [
  {
    id: "rules",
    label: "Rules",
    repeat: { rows: "rows", order: "order" },
    items: [number("score")],
  },
];
function pair(t) {
  const raw = scenarioForm("normal", { rows: {}, order: [], limit: 10, budget: 10 });
  const calls = [];
  const form = hostForm("demo", {
    ...raw,
    mutate(ops, rev) {
      calls.push({ ops, rev });
      return raw.mutate(ops, rev);
    },
  });
  const a = createEditor({ form, fields, groups }),
    b = createEditor({ form, fields, groups });
  t.after(() => {
    a.dispose();
    b.dispose();
  });
  return { a, b, calls, raw };
}
const decide = (state, choose = () => "keep") =>
  state.review.map((item) => ({ item, action: choose(item) }));
function resolve(a, choose) {
  const s = a.getSnapshot();
  assert.equal(s.canSave, false);
  assert.equal(a.resolveReview(s, decide(s, choose)), true);
}
async function seeded(t) {
  const pairOfEditors = pair(t);
  const { a, calls } = pairOfEditors;
  const keys = Array.from({ length: 4 }, () => a.addRow("rules"));
  assert.equal(await a.save(), "applied");
  calls.length = 0;
  return { ...pairOfEditors, keys };
}
test("peer reorder and local A edit submit only the A cell at the reviewed revision", async (t) => {
  const {
    a,
    b,
    calls,
    raw,
    keys: [A, B, C, D],
  } = await seeded(t);
  a.set(a.target("score", A), 42);
  b.moveRow("rules", B, A);
  assert.equal(await b.save(), "applied");
  const [entry] = a.getSnapshot().review;
  assert.equal(entry.kind, "independent");
  assert.equal(entry.required, false);
  resolve(a);
  assert.equal(calls.length, 1);
  assert.equal(await a.save(), "applied");
  assert.deepEqual(calls[1], {
    ops: [{ op: "set", path: ["rows", A, "score"], value: 42 }],
    rev: 3,
  });
  assert.deepEqual(raw.getSnapshot().value.order, [B, A, C, D]);
});
test("partial, duplicate, fabricated and stale choices never approve writes", async (t) => {
  const { a, b, calls } = pair(t);
  a.set(a.target("limit"), 42);
  a.set(a.target("budget"), 99);
  b.set(b.target("limit"), 24);
  await b.save();
  const s = a.getSnapshot(),
    old = decide(s);
  assert.deepEqual(
    s.review.map((i) => i.required),
    [true, false],
  );
  for (const invalid of [
    [],
    old.slice(1),
    [old[0], old[0]],
    structuredClone(old),
    [old[0], null],
  ]) {
    assert.equal(a.resolveReview(s, invalid), false);
  }
  b.set(b.target("limit"), 30);
  await b.save();
  assert.equal(a.resolveReview(s, old), false);
  assert.equal(a.resolveReview(a.getSnapshot(), old), false);
  assert.equal(await a.save(), "refused");
  assert.equal(a.read(a.target("limit")), 42);
  resolve(a, (i) => (i.required ? "discard" : "keep"));
  assert.equal(calls.length, 2);
  assert.equal(a.read(a.target("limit")), 30);
  b.set(b.target("budget"), 15);
  await b.save();
  assert.equal(await a.save(), "refused");
  assert.equal(a.getSnapshot().review[0].required, true);
  resolve(a);
  assert.equal(await a.save(), "applied");
  assert.deepEqual(calls[3], { rev: 4, ops: [{ path: ["budget"], op: "set", value: 99 }] });
});
test("equal displayed values still distinguish an override in both directions", async (t) => {
  const { a, b } = pair(t);
  for (const explicit of [true, false]) {
    a.set(a.target("limit"), 23);
    if (explicit) b.set(b.target("limit"), 10);
    else b.unset(b.target("limit"));
    assert.equal(await b.save(), "applied");
    const [item] = a.getSnapshot().review;
    assert.equal(item.kind, "inheritance");
    assert.equal(item.required, true);
    assert.deepEqual(item.initial, { value: 10, explicit: !explicit });
    assert.deepEqual(item.latest, { value: 10, explicit });
    resolve(a, () => "discard");
    assert.equal(a.getSnapshot().canSave, false);
  }
});
test("local unset versus changed explicit value needs approval, with legacy UI opt-out", async (t) => {
  const { a, b } = pair(t);
  b.set(b.target("limit"), 12);
  await b.save();
  a.unset(a.target("limit"));
  b.set(b.target("limit"), 19);
  await b.save();
  const [item] = a.getSnapshot().review;
  assert.equal(item.kind, "inheritance");
  assert.deepEqual(item.draft, { value: 10, explicit: false });
  const store = { t: (k) => k, getSnapshot: () => ({ locale: "ko" }) };
  const render = (conflictReview) =>
    renderToStaticMarkup(
      React.createElement(createFormUI(React).Review, { editor: a, store, conflictReview }),
    );
  assert.match(render(true), /선택 필요.*기준.*12.*초안.*상속.*10.*최신.*19.*radio.*disabled/);
  assert.doesNotMatch(render(false), /radio/);
  resolve(a);
  assert.equal(await a.save(), "applied");
  assert.equal(b.read(b.target("limit")), 10);
});
test("deleted row cannot be resurrected even with local order and independent edits", async (t) => {
  const {
    a,
    b,
    calls,
    keys: [A, B, C, D],
  } = await seeded(t);
  a.set(a.target("score", A), 21);
  a.set(a.target("score", B), 24);
  a.moveRow("rules", D, C);
  b.removeRow("rules", A);
  await b.save();
  const s = a.getSnapshot();
  const missing = s.review.find((i) => i.row === A);
  assert.equal(missing.canKeep, false);
  assert.equal(missing.required, true);
  assert.equal(a.resolveReview(s, decide(s)), false);
  resolve(a, (i) => (i.canKeep ? "keep" : "discard"));
  assert.equal(await a.save(), "applied");
  assert.deepEqual(
    calls[1].ops.map((o) => o.path),
    [["order"], ["rows", B, "score"]],
  );
  assert.deepEqual(
    b.rows("rules").map((r) => r.key),
    [B, D, C],
  );
});
test("two disputed removals have separate decisions and preserve peer additions", async (t) => {
  const {
    a,
    b,
    raw,
    keys: [A, B, C, D],
  } = await seeded(t);
  a.removeRow("rules", A);
  a.removeRow("rules", B);
  b.set(b.target("score", A), 15);
  b.set(b.target("score", B), 16);
  const X = b.addRow("rules", C);
  await b.save();
  assert.deepEqual(
    a.getSnapshot().review.map((i) => [i.row, i.required]),
    [
      [A, true],
      [B, true],
    ],
  );
  resolve(a, (i) => (i.row === A ? "keep" : "discard"));
  assert.equal(await a.save(), "applied");
  assert.deepEqual(raw.getSnapshot().value.order, [B, X, C, D]);
  assert.equal(raw.getSnapshot().value.rows[B].score, 16);
});
for (const choice of ["keep", "discard"])
  test("competing orders preserve inserts with " + choice, async (t) => {
    const {
      a,
      b,
      raw,
      keys: [A, B, C, D],
    } = await seeded(t);
    a.moveRow("rules", D, A);
    const Y = a.addRow("rules", B);
    a.set(a.target("score", Y), 76);
    b.moveRow("rules", C, B);
    const X = b.addRow("rules", C);
    await b.save();
    const s = a.getSnapshot();
    assert.equal(s.review.find((i) => i.kind === "order").required, true);
    assert.equal(
      a.resolveReview(
        s,
        decide(s, (i) => (i.kind === "insert" ? "discard" : "keep")),
      ),
      false,
    );
    resolve(a, (i) => (i.kind === "order" ? choice : "keep"));
    assert.equal(await a.save(), "applied");
    assert.deepEqual(
      raw.getSnapshot().value.order,
      choice === "keep" ? [D, X, A, Y, B, C] : [A, X, C, Y, B, D],
    );
    assert.equal(raw.getSnapshot().value.rows[Y].score, 76);
  });
test("silent revision changes invalidate confirmation and unknown outcomes require a decision", async (t) => {
  let live = { status: "ready", revision: 1, writable: true, value: { limit: 10 } };
  const form = {
    namespace: "demo",
    subscribe: () => () => {},
    getSnapshot: () => live,
    commit: async () => "unknown",
  };
  const a = createEditor({ form, fields });
  t.after(a.dispose);
  a.set(a.target("limit"), 42);
  assert.equal(await a.save(), "unknown");
  const s = a.getSnapshot();
  assert.equal(s.review[0].required, true);
  live = { ...live, revision: 2 };
  assert.equal(a.resolveReview(s, decide(s)), false);
  assert.equal(a.getSnapshot().currentRevision, 2);
  assert.equal(a.getSnapshot().uncertain, true);
});
test("fixed rows distinguish absent leaf from absent parent", (t) => {
  const initial = {
    status: "ready",
    revision: 1,
    writable: true,
    value: { rows: { A: { score: 23 } } },
  };
  const form = callbackForm("demo", initial, () => assert.fail());
  const a = createEditor({
    form,
    fields: [
      { ...number("score"), binding: { key: "score", row: "A", path: ["rows", "A", "score"] } },
    ],
  });
  t.after(a.dispose);
  a.set(a.target("score"), 25);
  form.accept({ ...initial, revision: 2, value: { rows: { A: {} } } });
  assert.equal(a.getSnapshot().review[0].canKeep, true);
  form.accept({ ...initial, revision: 3, value: { rows: {} } });
  assert.equal(a.getSnapshot().review[0].canKeep, false);
});

test("peer reset to the same default still blocks a staged row removal", async (t) => {
  const {
    a,
    b,
    keys: [A],
  } = await seeded(t);
  a.removeRow("rules", A);
  b.unset(b.target("score", A));
  assert.equal(await b.save(), "applied");
  const [entry] = a.getSnapshot().review;
  assert.equal(entry.kind, "remove");
  assert.equal(entry.required, true);
  resolve(a, () => "discard");
  assert.equal(a.getSnapshot().changes.length, 0);
  assert.equal(a.read(a.target("score", A)), 10);
});

test("peer edits of the same explicit cell are distinct from independent siblings", async (t) => {
  const {
    a,
    b,
    keys: [A, B],
    calls,
  } = await seeded(t);
  a.set(a.target("score", A), 22);
  a.set(a.target("score", B), 23);
  b.set(b.target("score", A), 55);
  assert.equal(await b.save(), "applied");
  const [first, second] = a.getSnapshot().review;
  assert.equal(first.kind, "field");
  assert.equal(first.required, true);
  assert.equal(second.kind, "independent");
  resolve(a, (item) => (item === first ? "discard" : "keep"));
  assert.equal(await a.save(), "applied");
  assert.deepEqual(calls[1].ops, [{ path: ["rows", B, "score"], op: "set", value: 23 }]);
  assert.equal(a.read(a.target("score", A)), 55);
});

for (const kind of ["discarded insertion", "peer deletion"]) {
  test("legacy rebase cannot retain a cell after " + kind, async (t) => {
    const { a, b, calls, keys } = await seeded(t);
    const added = kind === "discarded insertion";
    const row = added ? a.addRow("rules") : keys[0];
    const cell = a.target("score", row);
    a.set(cell, 21);
    a.set(a.target("budget"), 25);
    if (added) b.set(b.target("limit"), 15);
    else b.removeRow("rules", row);
    assert.equal(await b.save(), "applied");
    const s = a.getSnapshot();
    const decisions = s.changes.map(({ target }) => ({
      target,
      action: target.key === "order" ? "discard" : "keep",
    }));
    assert.equal(a.rebase(s, decisions), false);
    assert.equal(a.getSnapshot(), s);
    assert.equal(s.conflict, true);
    assert.equal(await a.save(), "refused");
    assert.equal(calls.length, 1);
    const store = { t: (key) => key, getSnapshot: () => ({ locale: "en" }) };
    const html = renderToStaticMarkup(
      React.createElement(createFormUI(React).Review, { editor: a, store, conflictReview: false }),
    );
    assert.match(html, /Row membership or order needs review/);
    assert.equal(a.rebase(s, decisions.map(({ target }) => ({
      target, action: target.key === "budget" ? "keep" : "discard",
    }))), true);
    assert.equal(await a.save(), "applied");
    assert.deepEqual(calls[1].ops, [{ op: "set", path: ["budget"], value: 25 }]);
    assert.ok(!a.rows("rules").some(r => r.key === row));
  });
}

function echoHost(t, initial, outcome = "refused") {
  let current = initial,
    notify,
    writes = 0;
  const editor = createEditor({
    fields,
    groups,
    form: {
      namespace: "demo",
      getSnapshot: () => structuredClone(current),
      subscribe(fn) {
        notify = fn;
        return () => {};
      },
      async commit() {
        writes++;
        return outcome;
      },
    },
  });
  t.after(editor.dispose);
  return {
    editor,
    writes: () => writes,
    silent(patch) { current = { ...current, ...patch }; },
    publish(patch = {}) {
      current = { ...current, ...patch };
      notify();
      return editor.getSnapshot();
    },
  };
}

const initialHost = {
  status: "ready",
  revision: 1,
  writable: true,
  base: { limit: 10, budget: 10, rows: {}, order: [] },
  value: { limit: 10, budget: 10, rows: {}, order: [] },
  user: {},
};

test("only unchanged review items retain choices, never the old approval", async (t) => {
  const { choiceToken } = await import("../src/conflicts.mjs");
  const { editor, publish, writes } = echoHost(t, initialHost);
  editor.set(editor.target("limit"), 11);
  editor.set(editor.target("budget"), 12);
  const value = { ...initialHost.value, limit: 20, budget: 21 };
  const first = publish({ revision: 2, value, user: { limit: 20, budget: 21 } });
  const tokens = (s) => s.review.map(choiceToken);
  const [limit, budget] = tokens(first);
  const echo = publish();
  assert.notEqual(echo.review[0], first.review[0]);
  assert.equal(tokens(echo)[0], limit);
  assert.equal(tokens(echo)[1], budget);
  assert.equal(editor.resolveReview(first, decide(first)), false);
  assert.equal(editor.resolveReview(echo, decide(first)), false);
  const changed = publish({ value: { ...value, limit: 30 }, user: { limit: 30, budget: 21 } });
  assert.notEqual(tokens(changed)[0], limit);
  assert.equal(tokens(changed)[1], budget);
  const inherited = publish({ base: { ...initialHost.base, budget: 15 } });
  assert.notEqual(tokens(inherited)[1], budget);
  const locked = publish({ writable: false });
  assert.notEqual(tokens(inherited)[0], tokens(locked)[0]);
  assert.equal(editor.resolveReview(locked, decide(locked)), false);
  const unlocked = publish({ writable: true });
  assert.notEqual(tokens(inherited)[0], tokens(unlocked)[0]);
  const next = publish({ revision: 3 });
  assert.notEqual(tokens(next)[0], tokens(unlocked)[0]);
  editor.set(editor.target("limit"), 31);
  assert.notEqual(tokens(next)[0], tokens(editor.getSnapshot())[0]);
  assert.equal(writes(), 0);
});

test("same-revision row reorder and deletion invalidate dependent selections", async (t) => {
  const { choiceToken } = await import("../src/conflicts.mjs");
  const rows = { a: { score: 10 }, b: { score: 20 } };
  const snapshot = (order, rows) => ({
    value: { ...initialHost.value, rows, order },
    user: { rows, order },
  });
  const { editor, publish, writes } = echoHost(t, {
    ...initialHost,
    ...snapshot(["a", "b"], rows),
  });
  editor.set(editor.target("score", "a"), 42);
  const first = publish({ revision: 2 });
  const token = (s) => choiceToken(s.review[0]);
  assert.equal(token(first), token(publish()));
  const moved = publish(snapshot(["b", "a"], rows));
  assert.notEqual(token(first), token(moved));
  const gone = publish(snapshot(["b"], { b: rows.b }));
  assert.notEqual(token(moved), token(gone));
  assert.equal(gone.review[0].canKeep, false);
  assert.equal(editor.resolveReview(gone, decide(gone)), false);
  assert.equal(writes(), 0);
});

test("lost response never carries a decision or triggers automatic resend", async (t) => {
  const { choiceToken } = await import("../src/conflicts.mjs");
  const { editor, publish, writes } = echoHost(t, initialHost, "unknown");
  editor.set(editor.target("limit"), 42);
  assert.equal(await editor.save(), "unknown");
  const before = editor.getSnapshot();
  const after = publish();
  assert.notEqual(choiceToken(before.review[0]), choiceToken(after.review[0]));
  assert.equal(editor.resolveReview(after, decide(before)), false);
  assert.equal(after.canSave, false);
  assert.equal(writes(), 1);
});

test("silent same-revision changes invalidate approval before resolving or rebasing", t => {
  for (const legacy of [false, true]) {
    const { editor, publish, silent, writes } = echoHost(t, initialHost);
    const target = editor.target("limit");
    editor.set(target, 11);
    const patch = limit => ({ value: { ...initialHost.value, limit }, user: { limit } });
    const first = publish({ revision: 2, ...patch(20) });
    silent(patch(30));
    const accept = state => legacy
      ? editor.rebase(state, [{ target, action: "keep" }])
      : editor.resolveReview(state, decide(state));
    assert.equal(accept(first), false);
    const next = editor.getSnapshot();
    assert.equal(next.review[0].latest.value, 30);
    assert.equal(accept(next), true);
    assert.equal(writes(), 0);
  }
});

test("reviewing many cell edits does not rescan the live order per cell", async () => {
  const { bindForm } = await import("../src/addressed.mjs");
  const { planReview, choiceToken } = await import("../src/conflicts.mjs");
  const order = Array.from({ length: 256 }, (_, i) => "r" + i);
  const rows = Object.fromEntries(order.map((key) => [key, { score: 10 }]));
  const value = { rows, order };
  const snapshot = { status: "ready", writable: true, revision: 2, value, base: value, user: {} };
  const form = bindForm(callbackForm("demo", snapshot, assert.fail), [], groups);
  const view = form.getSnapshot();
  const changes = order.map((row) => {
    const id = "score:" + row;
    return { id, target: form.targets.get(id), initial: 10, overridden: false, before: 10, after: 11 };
  });
  const index = form.rows.cells.get(changes[0].id).index;
  let reads = 0;
  index.sequence = new Proxy(index.sequence, {
    get(sequence, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) reads++;
      return Reflect.get(sequence, key, receiver);
    },
  });
  const first = planReview(form, view, changes, new Map(), false);
  const { items } = first;
  assert.equal(items.length, order.length);
  assert.ok(items.every((item) => item.kind === "independent" && item.canKeep));
  assert.ok(reads <= order.length, "live order reads: " + reads);

  const fresh = form.getSnapshot();
  let orderReads = 0;
  fresh.value = new Proxy(fresh.value, {
    get(values, key, receiver) {
      if (key === index.id) orderReads++;
      return Reflect.get(values, key, receiver);
    },
  });
  const recheck = () => planReview(form, fresh, changes, new Map(), false, undefined, first, true);
  const unchanged = recheck();
  assert.equal(orderReads, 1);
  assert.equal(unchanged.items.length, items.length);
  assert.ok(unchanged.items.every((item, i) => choiceToken(item) === choiceToken(items[i])));
  fresh.base[index.id] = JSON.stringify([...order].reverse());
  const changed = recheck();
  assert.equal(orderReads, 2);
  assert.equal(changed.items.length, items.length);
  assert.ok(changed.items.every((item, i) => choiceToken(item) !== choiceToken(items[i])));
});
