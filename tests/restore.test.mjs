import test from "node:test";
import assert from "node:assert/strict";
import { createEditor, hostForm, callbackForm } from "dslyx/settings";
import { scenarioForm } from "../playground/sample.mjs";

const field = (id) => ({
  id,
  label: id,
  type: "number",
  default: 10,
  restorable: true,
  binding: { key: id, path: [id] },
});
const fields = [field("a"), field("b")];
const groups = [
  {
    id: "rules",
    label: "Rules",
    restorable: true,
    repeat: { rows: "rows", order: "order" },
    items: [field("score")],
  },
];
const initial = {
  a: 10,
  b: 10,
  rows: { A: { score: 10 }, B: { score: 12 }, C: { score: 13 } },
  order: ["A", "B", "C"],
};
function setup(t, base = initial) {
  const raw = scenarioForm("normal", base),
    calls = [];
  const form = hostForm("demo", {
    ...raw,
    mutate(ops, revision) {
      calls.push({ ops, revision });
      return raw.mutate(ops, revision);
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
const save = async (editor) => assert.equal(await editor.save(), "applied");
const stage = (editor, id) => editor.stageRestore(editor.getSnapshot(), id);
const items = (editor) => editor.getSnapshot().restores;
test("restore A through peer reorder and B edit, preserving B and writing only one unset", async (t) => {
  const { a, b, calls, raw } = setup(t);
  const A = a.target("score", "A"),
    B = a.target("score", "B");
  a.set(A, 17);
  a.set(B, 21);
  await save(a);
  const previous = a.getSnapshot();
  b.moveRow("rules", "B", "A");
  b.set(B, 51);
  await save(b);
  assert.equal(a.stageRestore(previous, a.locate(A)), false);
  assert.equal(stage(a, a.locate(B)), false);
  assert.equal(stage(a, a.locate(A)), true);
  assert.equal(calls.length, 2);
  assert.equal(a.read(A), 10);
  a.discard();
  assert.equal(a.read(A), 17);
  assert.equal(stage(a, a.locate(A)), true);
  await save(a);
  assert.deepEqual(calls[2], { revision: 3, ops: [{ op: "unset", path: ["rows", "A", "score"] }] });
  assert.deepEqual(raw.getSnapshot().value.order, ["B", "A", "C"]);
  assert.equal(a.read(B), 51);
  assert.equal(stage(a, a.locate(A)), true);
  await save(a);
  assert.equal(a.read(A), 17);
  assert.equal(a.read(B), 51);
});
test("equal override round trip restores existence, not just display value", async (t) => {
  const { a, raw } = setup(t);
  a.set(a.target("a"), 10);
  await save(a);
  assert.equal(raw.getSnapshot().user.a, 10);
  assert.ok(stage(a, "a"));
  await save(a);
  assert.equal(Object.hasOwn(raw.getSnapshot().user, "a"), false);
  assert.ok(stage(a, "a"));
  await save(a);
  assert.equal(raw.getSnapshot().user.a, 10);
});
test("same value with changed override, subsequent edits and stale choices cannot replay", async (t) => {
  const { a, b } = setup(t);
  a.set(a.target("a"), 10);
  await save(a);
  b.unset(b.target("a"));
  await save(b);
  assert.deepEqual(items(a), [{ id: "a", changed: true }]);
  assert.equal(stage(a, "a"), false);
  b.set(b.target("a"), 10);
  await save(b);
  assert.equal(stage(a, "a"), false);
  a.set(a.target("b"), 42);
  await save(a);
  assert.deepEqual(items(a), [{ id: "b", changed: false }]);
  a.set(a.target("a"), 76);
  assert.equal(stage(a, "b"), false);
  a.discard();
  assert.ok(stage(a, "b"));
  b.set(b.target("b"), 15);
  await save(b);
  assert.equal(await a.save(), "refused");
  assert.equal(a.getSnapshot().review[0].required, true);
  assert.equal(b.read(b.target("b")), 15);
});
test("inherited order round trips with unset and set, peer cell survives review", async (t) => {
  const { a, b, calls, raw } = setup(t);
  a.moveRow("rules", "B", "A");
  await save(a);
  const id = items(a)[0].id;
  assert.ok(stage(a, id));
  b.set(b.target("score", "B"), 41);
  await save(b);
  const review = a.getSnapshot();
  assert.equal(review.review[0].required, false);
  assert.ok(a.resolveReview(review, [{ item: review.review[0], action: "keep" }]));
  await save(a);
  assert.deepEqual(calls[2].ops, [{ op: "unset", path: ["order"] }]);
  assert.deepEqual(raw.getSnapshot().value.order, initial.order);
  assert.equal(a.read(a.target("score", "B")), 41);
  assert.ok(stage(a, id));
  await save(a);
  assert.deepEqual(calls[3].ops, [{ op: "set", path: ["order"], value: ["B", "A", "C"] }]);
  b.moveRow("rules", "C", "A");
  await save(b);
  assert.equal(stage(a, id), false);
});
test("concurrent insertion after staging inherited order cannot be removed by restore", async (t) => {
  const { a, b, raw } = setup(t);
  a.moveRow("rules", "B", "A");
  await save(a);
  assert.ok(stage(a, items(a)[0].id));
  const added = b.addRow("rules");
  await save(b);
  const review = a.getSnapshot();
  assert.equal(review.review[0].canKeep, false);
  assert.equal(a.resolveReview(review, [{ item: review.review[0], action: "keep" }]), false);
  assert.equal(await a.save(), "refused");
  assert.ok(raw.getSnapshot().value.order.includes(added));
});
test("new and deleted rows never enter history, deletion also retires pending candidates", async (t) => {
  const { a, b } = setup(t, { ...initial, rows: {}, order: [] });
  const key = a.addRow("rules"),
    target = a.target("score", key);
  a.set(target, 20);
  await save(a);
  assert.deepEqual(items(a), []);
  a.set(target, 31);
  await save(a);
  const [{ id }] = items(a);
  b.removeRow("rules", key);
  await save(b);
  assert.deepEqual(items(a), []);
  assert.equal(stage(a, id), false);
  assert.deepEqual(items(b), []);
});
test("opt-in excludes secrets, masked inputs and outputs, custom and unmarked fields", async (t) => {
  const options = [
    { restorable: false },
    { secret: true },
    { masked: true },
    {},
    {},
    { type: "custom" },
    {},
  ];
  const definitions = options.map((extra, i) => ({ ...field("f" + i), type: "text", ...extra }));
  const raw = scenarioForm(
    "normal",
    Object.fromEntries(definitions.map(({ id }, i) => [id, i === 3 ? "••••" : "before"])),
  );
  const editor = createEditor({ fields: definitions, form: hostForm("test", raw) });
  t.after(editor.dispose);
  for (const { id } of definitions)
    editor.set(editor.target(id), id === "f4" ? "****0123" : "after");
  await save(editor);
  assert.deepEqual(items(editor), [{ id: "f6", changed: false }]);
  for (const { id } of definitions.slice(0, -1)) assert.equal(stage(editor, id), false);
  editor.dispose();
  assert.deepEqual(items(editor), []);
  assert.equal(stage(editor, "f6"), false);
  const fresh = createEditor({ fields: definitions, form: hostForm("test", raw) });
  assert.deepEqual(items(fresh), []);
  fresh.dispose();
});
for (const outcome of ["unknown", "refused", "mismatch", "throw"])
  test("never record unconfirmed writes: " + outcome, async (t) => {
    const ready = {
      status: "ready",
      revision: 1,
      writable: true,
      value: initial,
      user: {},
      base: initial,
    };
    const form = callbackForm("test", ready, () => {
      if (outcome === "throw") throw Error("unavailable");
      const a = outcome === "mismatch" ? 14 : 20;
      return {
        outcome: outcome === "mismatch" ? "applied" : outcome,
        snapshot: { ...ready, revision: 2, user: { a }, value: { ...initial, a } },
      };
    });
    const editor = createEditor({ fields, form });
    t.after(editor.dispose);
    editor.set(editor.target("a"), 20);
    assert.notEqual(await editor.save(), "applied");
    assert.deepEqual(items(editor), []);
  });
test("immediate mode still requires explicit save of an inverse", async (t) => {
  const raw = scenarioForm("normal", initial);
  const editor = createEditor({ fields, mode: "immediate", form: hostForm("test", raw) });
  t.after(editor.dispose);
  assert.equal(await editor.set(editor.target("a"), 22), "applied");
  assert.ok(stage(editor, "a"));
  editor.set(editor.target("b"), 31);
  assert.equal(raw.getSnapshot().revision, 2);
  await save(editor);
  assert.equal(raw.getSnapshot().value.a, 10);
});
test("staged explicit order inverse also rejects a second peer sort", async (t) => {
  const { a, b } = setup(t);
  a.moveRow("rules", "B", "A");
  await save(a);
  a.moveRow("rules", "C", "B");
  await save(a);
  assert.ok(stage(a, items(a)[0].id));
  b.moveRow("rules", "A", "C");
  await save(b);
  const s = a.getSnapshot();
  assert.equal(s.review[0].canKeep, false);
  assert.equal(a.resolveReview(s, [{ item: s.review[0], action: "keep" }]), false);
  assert.equal(await a.save(), "refused");
});

test("restore uses the newly inherited default and never writes the old base as an override", async (t) => {
  const ready = {
    status: "ready",
    revision: 1,
    writable: true,
    base: { a: 10 },
    value: { a: 10 },
    user: {},
  };
  const form = callbackForm("demo", ready, () => ({
    outcome: "applied",
    snapshot: { ...ready, revision: 2, value: { a: 14 }, user: { a: 14 } },
  }));
  const editor = createEditor({ fields, form });
  t.after(editor.dispose);
  editor.set(editor.target("a"), 14);
  await save(editor);
  form.accept({ ...ready, revision: 3, base: { a: 27 }, value: { a: 14 }, user: { a: 14 } });
  assert.ok(stage(editor, "a"));
  assert.equal(editor.read(editor.target("a")), 27);
  assert.equal(editor.getSnapshot().changes[0].inherit, true);
});

for (const changed of ["base", "value"]) {
  test("restore rechecks a silent same-revision change to " + changed, async (t) => {
    const raw = scenarioForm("normal", { a: 10 });
    let base = { a: 10 };
    const writes = [];
    const form = hostForm("demo", {
      ...raw,
      getSnapshot() {
        const current = raw.getSnapshot();
        return { ...current, base, value: { ...base, ...current.user } };
      },
      mutate(ops, revision) {
        writes.push(ops);
        return raw.mutate(ops, revision);
      },
    });
    const editor = createEditor({ fields, form });
    t.after(editor.dispose);
    const a = editor.target("a");
    editor.set(a, 17);
    await save(editor);
    const review = editor.getSnapshot();
    assert.deepEqual(review.restores, [{ id: "a", changed: false }]);
    if (changed === "base") base = { a: 21 };
    else raw.getSnapshot().user.a = 19;
    assert.equal(form.getSnapshot().revision, review.currentRevision);
    assert.equal(editor.getSnapshot(), review);

    if (changed === "base") {
      assert.equal(editor.stageRestore(review, "a"), true);
      assert.equal(editor.read(a), 21);
      assert.equal(editor.getSnapshot().changes[0].after, 21);
      await save(editor);
      assert.deepEqual(writes[1], [{ op: "unset", path: ["a"] }]);
      assert.equal(editor.read(a), 21);
      assert.deepEqual(form.getSnapshot().user, {});
    } else {
      assert.equal(editor.stageRestore(review, "a"), false);
      assert.equal(editor.read(a), 19);
      assert.deepEqual(items(editor), [{ id: "a", changed: true }]);
      assert.equal(editor.getSnapshot().canSave, false);
      assert.equal(writes.length, 1);
    }
  });
}

for (const outcome of ["refused", "unknown", "throw"])
  test("previous restore remains usable only after a definite refusal: " + outcome, async (t) => {
    const ready = {
      status: "ready", writable: true, revision: 1, base: initial, value: initial, user: {},
    };
    const calls = [];
    const form = callbackForm("demo", ready, (request) => {
      calls.push(request);
      if (calls.length === 1)
        return {
          outcome: "applied",
          snapshot: { ...ready, revision: 2, value: { ...initial, a: 20 }, user: { a: 20 } },
        };
      if (outcome === "throw") throw Error("response lost");
      return { outcome };
    });
    const editor = createEditor({ fields, form });
    t.after(editor.dispose);
    editor.set(editor.target("a"), 20);
    await save(editor);
    assert.deepEqual(items(editor), [{ id: "a", changed: false }]);

    editor.set(editor.target("b"), 30);
    const refused = outcome === "refused";
    assert.equal(await editor.save(), refused ? "refused" : "unknown");
    assert.equal(editor.getSnapshot().uncertain, !refused);
    editor.discard();
    assert.deepEqual(items(editor), refused ? [{ id: "a", changed: false }] : []);
    assert.equal(stage(editor, "a"), refused);
    assert.equal(editor.read(editor.target("a")), refused ? 10 : 20);
    assert.equal(editor.read(editor.target("b")), 10);
    assert.equal(editor.getSnapshot().canSave, refused);
    assert.equal(calls.length, 2);
  });

test("local edits keep checked text restorable but a masked peer value retires it", async (t) => {
  const form = hostForm("demo", scenarioForm("normal", { note: "", a: 10 }));
  const options = { form, fields: [{ ...field("note"), type: "text", default: "" }, field("a")] };
  const editor = createEditor(options);
  const peer = createEditor(options);
  t.after(() => {
    editor.dispose();
    peer.dispose();
  });
  editor.set(editor.target("note"), "saved text");
  await save(editor);
  editor.set(editor.target("a"), 12);
  assert.deepEqual(items(editor), [{ id: "note", changed: false }]);
  editor.discard();
  peer.set(peer.target("note"), "updated [masked]");
  await save(peer);
  assert.deepEqual(items(editor), []);
  assert.equal(stage(editor, "note"), false);
});

for (const omitted of ["set", "unset"]) {
  test("a partial acknowledgement cannot confirm a mixed batch missing " + omitted, async (t) => {
    const raw = scenarioForm("normal", initial);
    // Both operations change ownership without changing either displayed value.
    assert.equal(await raw.mutate([{ op: "set", path: ["b"], value: 10 }], 1), true);
    const calls = [];
    const form = hostForm("demo", {
      ...raw,
      mutate(ops, revision) {
        calls.push({ ops, revision });
        return raw.mutate(calls.length === 1 ? ops.filter(op => op.op !== omitted) : ops, revision);
      },
    });
    const editor = createEditor({ form, fields });
    t.after(editor.dispose);
    editor.set(editor.target("a"), 10);
    editor.unset(editor.target("b"));
    assert.equal(await editor.save(), "unknown");
    const review = editor.getSnapshot();
    assert.deepEqual(raw.getSnapshot().user, omitted === "set" ? {} : { a: 10, b: 10 });
    assert.deepEqual(review.changes.map(c => [c.id, c.inherit]), [["a", false], ["b", true]]);
    assert.equal(review.uncertain, true);
    assert.equal(review.conflict, true);
    assert.equal(review.canSave, false);
    assert.deepEqual(review.restores, []);
    assert.equal(await editor.save(), "unknown");
    assert.equal(calls.length, 1);

    const missing = omitted === "set" ? "a" : "b";
    assert.equal(editor.resolveReview(review, review.review.map(item => ({
      item, action: item.id === missing ? "keep" : "discard",
    }))), true);
    assert.equal(calls.length, 1);
    await save(editor);
    const set = { op: "set", path: ["a"], value: 10 };
    const unset = { op: "unset", path: ["b"] };
    assert.deepEqual(calls, [
      { revision: 2, ops: [set, unset] },
      { revision: 3, ops: [omitted === "set" ? set : unset] },
    ]);
    assert.deepEqual(raw.getSnapshot().user, { a: 10 });
    assert.deepEqual(editor.getSnapshot().changes, []);
    assert.deepEqual(items(editor), [{ id: missing, changed: false }]);
  });
}
