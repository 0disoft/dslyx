import { test } from "node:test";
import assert from "node:assert/strict";
import { flatCallbackForm as callbackForm, createFlatEditor as createEditor } from "dslyx/settings";

const fields = [
  { id: "enabled", type: "toggle" },
  { id: "note", type: "text", required: true, maxLength: 12 },
  { id: "limit", type: "number", integer: true, min: 1, max: 9 },
  {
    id: "tone",
    type: "select",
    options: [
      { value: "a", label: "A" },
      { value: "b", label: "B" },
    ],
  },
  { id: "extra", type: "custom", validate: (value) => (value === "bad" ? "blocked" : undefined) },
];
const base = { enabled: true, note: "base", limit: 3, tone: "a", extra: "ok" };
function snapshot(revision = 1, user = {}) {
  return { status: "ready", revision, writable: true, user, base, value: { ...base, ...user } };
}
function apply(view, ops) {
  const user = { ...view.user };
  for (const op of ops) {
    if (op.op === "set") user[op.path[0]] = op.value;
    else delete user[op.path[0]];
  }
  return snapshot(view.revision + 1, user);
}
function fixture(mode = "staged", write, initial = snapshot()) {
  const calls = [];
  const form = callbackForm(initial, async (ops, revision) => {
    calls.push({ ops, revision });
    if (write) return write(ops, revision);
    return { ok: true, snapshot: apply(form.getSnapshot(), ops) };
  });
  return { form, calls, editor: createEditor({ fields, mode, form }) };
}

test("staged changes use the first revision and share one pending write", async () => {
  const { editor, calls, form } = fixture();
  editor.set("note", "draft");
  editor.set("limit", "8");
  editor.set("tone", "b");
  assert.equal(calls.length, 0);
  const first = editor.save();
  assert.equal(first, editor.save());
  assert.ok(editor.getSnapshot().pending);
  assert.equal(await first, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].revision, 1);
  assert.deepEqual(form.getSnapshot().user, { note: "draft", limit: 8, tone: "b" });
  assert.equal(editor.getSnapshot().changes.length, 0);
  assert.equal(await editor.save(), false);
});

test("invalid scalar, blank number, choice and custom values block the entire batch", async () => {
  const { editor, calls } = fixture();
  for (const [id, value, issue] of [
    ["limit", "", "number"],
    ["limit", 0, "range"],
    ["limit", 10, "range"],
    ["limit", 1.2, "integer"],
    ["limit", NaN, "number"],
    ["enabled", "false", "boolean"],
    ["tone", "x", "choice"],
    ["note", "  ", "text"],
    ["note", "a".repeat(13), "length"],
    ["extra", "bad", "blocked"],
  ]) {
    editor.set(id, value);
    assert.equal(editor.getSnapshot().errors[id], issue);
    assert.equal(await editor.save(), false);
    editor.discard();
  }
  assert.equal(calls.length, 0);
});

test("an explicit override equal to its base is still cleared with unset", async () => {
  const { editor, calls, form } = fixture("staged", null, snapshot(0, { note: "base" }));
  editor.unset("note");
  assert.equal(editor.getSnapshot().changes[0].inherit, true);
  await editor.save();
  assert.deepEqual(calls[0], { ops: [{ op: "unset", path: ["note"] }], revision: 0 });
  assert.deepEqual(form.getSnapshot().user, {});
});

test("failure retains both drafts and field location for retry", async () => {
  let fail = true;
  const { editor, calls } = fixture("staged", (ops) => {
    if (fail) throw Object.assign(Error("private transport detail"), { field: "limit" });
    return { ok: true, snapshot: apply(snapshot(), ops) };
  });
  editor.set("note", "keep");
  editor.set("limit", 6);
  assert.equal(await editor.save(), false);
  assert.deepEqual(editor.getSnapshot().failure, { id: "limit", code: "failed" });
  assert.equal(editor.getSnapshot().values.note, "keep");
  fail = false;
  assert.equal(await editor.save(), true);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(editor.getSnapshot().failure, undefined);
});

test("two editors cannot overwrite without reviewing the latest revision", async () => {
  const { form, editor, calls } = fixture();
  const other = createEditor({ fields, form });
  editor.set("note", "mine");
  other.set("note", "theirs");
  await other.save();
  assert.equal(await editor.save(), false);
  assert.equal(editor.getSnapshot().changes[0].before, "theirs");
  assert.equal(editor.getSnapshot().values.note, "mine");
  assert.equal(calls.length, 1);
  form.accept(snapshot(3, { note: "newer" }));
  assert.equal(editor.rebase(2), false);
  assert.equal(editor.rebase(3), true);
  assert.equal(form.getSnapshot().value.note, "newer");
  assert.equal(await editor.save(), true);
  assert.equal(form.getSnapshot().value.note, "mine");
});

test("late success cannot erase a newer external snapshot", async () => {
  const gate = Promise.withResolvers();
  const { form, editor } = fixture("staged", () => gate.promise);
  editor.set("note", "mine");
  const saving = editor.save();
  await Promise.resolve();
  form.accept(snapshot(3, { note: "other" }));
  gate.resolve({ ok: true, snapshot: snapshot(2, { note: "mine" }) });
  assert.equal(await saving, false);
  assert.ok(editor.getSnapshot().conflict);
  assert.equal(editor.getSnapshot().values.note, "mine");
  editor.discard();
  assert.equal(editor.getSnapshot().values.note, "other");
  assert.equal(form.accept(snapshot(2)), false);
});

test("immediate edits during a write coalesce and can revert to the previous value", async () => {
  const gate = Promise.withResolvers();
  const { editor, calls, form } = fixture("immediate", async (ops, revision) => {
    if (revision === 1) await gate.promise;
    return { ok: true, snapshot: apply(form.getSnapshot(), ops) };
  });
  const saving = editor.set("limit", 6);
  await Promise.resolve();
  editor.set("limit", 8);
  editor.set("limit", 3);
  assert.equal(calls.length, 1);
  gate.resolve();
  await saving;
  assert.deepEqual(
    calls.map((c) => [c.revision, c.ops[0].value]),
    [
      [1, 6],
      [2, 3],
    ],
  );
  assert.equal(form.getSnapshot().value.limit, 3);
  assert.equal(editor.getSnapshot().changes.length, 0);
});

test("false or mismatched acknowledgements never count as saved", async () => {
  for (const response of [
    { ok: false },
    { ok: true },
    { ok: true, snapshot: snapshot(2, { note: "different" }) },
  ]) {
    const { editor } = fixture("staged", () => response);
    editor.set("note", "retry");
    assert.equal(await editor.save(), false);
    assert.equal(editor.getSnapshot().values.note, "retry");
    assert.equal(editor.getSnapshot().failure.code, "refused");
  }
});

test("read-only snapshots and disposal prevent writes", async () => {
  const { editor, form, calls } = fixture();
  form.accept({ ...snapshot(2), writable: false });
  editor.set("note", "blocked");
  assert.equal(editor.getSnapshot().changes.length, 0);
  form.accept(snapshot(3));
  editor.set("note", "draft");
  const result = editor.save();
  editor.dispose();
  assert.equal(await result, false);
  assert.equal(calls.length, 0);
});

test("a new revision arriving before dispatch blocks the stale request", async () => {
  const { editor, form, calls } = fixture();
  editor.set("limit", 5);
  const saving = editor.save();
  form.accept(snapshot(2, { limit: 7 }));
  assert.equal(await saving, false);
  assert.equal(calls.length, 0);
  assert.equal(editor.getSnapshot().conflict, true);
  assert.equal(editor.getSnapshot().values.limit, 5);
});

test("a second staged edit survives acknowledgement of the first draft", async () => {
  const gate = Promise.withResolvers();
  const { editor, form } = fixture("staged", async (ops) => {
    await gate.promise;
    return { ok: true, snapshot: apply(form.getSnapshot(), ops) };
  });
  editor.set("note", "first");
  const first = editor.save();
  await Promise.resolve();
  editor.set("note", "second");
  gate.resolve();
  assert.ok(await first);
  assert.equal(form.getSnapshot().value.note, "first");
  assert.equal(editor.getSnapshot().values.note, "second");
  assert.equal(editor.getSnapshot().revision, 2);
  assert.ok(await editor.save());
  assert.equal(form.getSnapshot().value.note, "second");
});

test("a refused multi-field batch reports a form error without blaming the first input", async () => {
  const { editor } = fixture("staged", () => ({ ok: false }));
  editor.set("note", "draft");
  editor.set("limit", 5);
  await editor.save();
  assert.deepEqual(editor.getSnapshot().failure, { id: null, code: "refused" });
  assert.equal(editor.getSnapshot().changes.length, 2);
});

test("a pending save cannot silently rebase a queued edit over another writer", async () => {
  const gate = Promise.withResolvers();
  const { editor, calls } = fixture("immediate", async (ops, revision) => {
    if (revision === 1) return gate.promise;
    return { ok: true, snapshot: snapshot(4, { note: "mine", limit: 5 }) };
  });
  const saving = editor.set("note", "mine");
  await Promise.resolve();
  editor.set("limit", 5);
  gate.resolve({ ok: true, snapshot: snapshot(3, { note: "mine", limit: 7 }) });
  await saving;
  assert.equal(calls.length, 1);
  assert.equal(editor.getSnapshot().conflict, true);
  assert.equal(editor.getSnapshot().values.limit, 5);
  assert.equal(editor.getSnapshot().changes[0].before, 7);
});

test("malformed numeric constraints fail before an editor subscribes", () => {
  const { form } = fixture();
  for (const limits of [{ min: 10, max: 1 }, { min: NaN }, { max: "99" }])
    assert.throws(
      () => createEditor({ form, fields: [{ id: "limit", type: "number", ...limits }] }),
      /limit/,
    );
});

test("loading cannot make a stale revision writable after a conflict", async () => {
  let view = snapshot(3);
  let notify;
  const form = {
    getSnapshot: () => view,
    subscribe(listener) {
      notify = listener;
      return () => {};
    },
    mutate: async () => assert.fail("stale draft was submitted"),
  };
  const editor = createEditor({ fields, form });
  editor.set("note", "mine");
  const latest = snapshot(5, { note: "other" });
  function publish(next) {
    view = next;
    notify();
  }
  publish(latest);
  assert.ok(editor.getSnapshot().conflict);
  publish({ ...latest, status: "loading" });
  publish(snapshot(3));
  assert.equal(editor.getSnapshot().writable, false);
  assert.equal(await editor.save(), false);
  publish(latest);
  assert.ok(editor.getSnapshot().conflict);
  assert.equal(editor.getSnapshot().changes[0].before, "other");
  assert.equal(editor.getSnapshot().values.note, "mine");
  assert.ok(editor.rebase(5));
  assert.ok(editor.getSnapshot().canSave);
  editor.dispose();
});

test("reverting an unsent field during another write preserves inheritance", async () => {
  for (const mode of ["immediate", "staged"]) {
    const gate = Promise.withResolvers();
    const { editor, calls, form } = fixture(mode, async (ops) => {
      await gate.promise;
      return { ok: true, snapshot: apply(form.getSnapshot(), ops) };
    });
    const saving = editor.set("enabled", false) ?? editor.save();
    await Promise.resolve();
    assert.equal(calls.length, 1);
    editor.set("limit", 4);
    editor.set("limit", 3);
    assert.deepEqual(editor.getSnapshot().changes.map((change) => change.id), ["enabled"]);
    gate.resolve();
    assert.equal(await saving, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(editor.getSnapshot().changes, []);
    assert.deepEqual(form.getSnapshot().user, { enabled: false });

    const updated = { ...base, limit: 7 };
    const user = form.getSnapshot().user;
    form.accept({ ...snapshot(3, user), base: updated, value: { ...updated, ...user } });
    assert.equal(editor.getSnapshot().values.limit, 7);
    editor.dispose();
  }
});

test("failed initial refresh releases the form subscription and disables late callbacks", () => {
  for (const failRelease of [false, true]) {
    const lookup = new Error("snapshot unavailable");
    const release = new Error("unsubscribe failed");
    let reads = 0;
    let releases = 0;
    let notify;
    const form = {
      getSnapshot() {
        if (++reads === 2) throw lookup;
        return snapshot();
      },
      subscribe(listener) {
        notify = listener;
        return () => {
          releases++;
          if (failRelease) throw release;
        };
      },
    };
    assert.throws(
      () => createEditor({ form, fields }),
      (error) => {
        if (!failRelease) return error === lookup;
        assert.equal(error.cause, lookup);
        assert.deepEqual(error.errors, [lookup, release]);
        return true;
      },
    );
    assert.equal(releases, 1);
    notify();
    assert.equal(reads, 2);
  }
});

test("a partial success cannot retire a batch mixing a value and an inheritance reset", async (t) => {
  for (const omitted of ["set", "unset"]) {
    // The override and base look identical, so checking effective values alone is insufficient.
    const initial = snapshot(1, { note: "base" });
    const { editor, calls, form } = fixture(
      "staged",
      (ops, revision) => {
        const applied = revision === 1 ? ops.filter((op) => op.op !== omitted) : ops;
        return { ok: true, snapshot: apply(form.getSnapshot(), applied) };
      },
      initial,
    );
    t.after(() => editor.dispose());
    editor.set("limit", 6);
    editor.unset("note");
    assert.equal(await editor.save(), false);
    assert.deepEqual(form.getSnapshot().user, omitted === "unset" ? { limit: 6, note: "base" } : {});
    const state = editor.getSnapshot();
    assert.deepEqual(state.failure, { id: null, code: "refused" });
    assert.equal(state.currentRevision, 2);
    assert.equal(state.conflict, true);
    assert.equal(state.canSave, false);
    assert.deepEqual(
      state.changes.map(({ id, after, inherit }) => [id, after, inherit]),
      [
        ["limit", 6, false],
        ["note", "base", true],
      ],
    );
    assert.equal(await editor.save(), false);
    assert.equal(calls.length, 1);
    assert.equal(editor.rebase(2), true);
    assert.equal(await editor.save(), true);
    assert.deepEqual(
      calls.map((call) => call.revision),
      [1, 2],
    );
    assert.deepEqual(form.getSnapshot().user, { limit: 6 });
    assert.deepEqual(editor.getSnapshot().changes, []);
    assert.equal(editor.getSnapshot().failure, undefined);
  }
});

test("immediate failure holds queued edits until one explicit retry", { timeout: 5000 }, async (t) => {
  const started = Promise.withResolvers();
  const first = Promise.withResolvers();
  const { editor, calls, form } = fixture("immediate", (ops) => {
    if (calls.length === 1) {
      started.resolve();
      return first.promise;
    }
    return { ok: true, snapshot: apply(form.getSnapshot(), ops) };
  });
  t.after(() => editor.dispose());
  const saving = editor.set("limit", 4);
  await started.promise;
  editor.set("limit", 5);
  editor.set("note", "draft");
  editor.set("limit", 8);
  assert.equal(editor.getSnapshot().pending, true);
  first.reject(new Error("transport unavailable"));
  assert.equal(await saving, false);

  assert.deepEqual(calls, [{ revision: 1, ops: [{ op: "set", path: ["limit"], value: 4 }] }]);
  assert.deepEqual(form.getSnapshot(), snapshot());
  const failed = editor.getSnapshot();
  assert.equal(failed.pending, false);
  assert.equal(failed.canSave, true);
  assert.deepEqual(failed.failure, { id: "limit", code: "failed" });
  assert.equal(failed.values.limit, 8);
  assert.equal(failed.values.note, "draft");

  const retry = editor.save();
  assert.equal(editor.save(), retry);
  assert.equal(await retry, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].revision, 1);
  assert.deepEqual(calls[1].ops, [
    { op: "set", path: ["limit"], value: 8 },
    { op: "set", path: ["note"], value: "draft" },
  ]);
  assert.deepEqual(form.getSnapshot(), snapshot(2, { limit: 8, note: "draft" }));
  assert.deepEqual(editor.getSnapshot().changes, []);
  assert.equal(editor.getSnapshot().failure, undefined);
});

test("draft updates preserve own property descriptors and isolate inherited keys", () => {
  const form = callbackForm(snapshot(), async () => ({ ok: false }));
  const editor = createEditor({ form, fields: [...fields, { id: "__proto__", type: "custom" }] });
  const original = editor.getSnapshot().values;
  const payload = { nested: true };
  editor.set("limit", 6);
  editor.set("__proto__", payload);
  const { values } = editor.getSnapshot();
  assert.equal(original.limit, 3);
  assert.equal(form.getSnapshot().value.limit, 3);
  assert.equal(Object.getPrototypeOf(values), Object.prototype);
  assert.deepEqual(Object.getOwnPropertyDescriptor(values, "limit"), {
    value: 6, writable: true, enumerable: true, configurable: true,
  });
  assert.deepEqual(Object.getOwnPropertyDescriptor(values, "__proto__"), {
    value: payload, writable: false, enumerable: true, configurable: true,
  });
  editor.dispose();
});
