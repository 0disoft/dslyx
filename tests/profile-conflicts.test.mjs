import test from "node:test";
import assert from "node:assert/strict";
import { createEditor, hostForm } from "dslyx/settings";
import { scenarioForm } from "../playground/scenario.mjs";
import { groups, profileForm } from "../scripts/pilot/profile-form.mjs";

const profile = (generation) => ({
  generation,
  order: ["r1", "r2"],
  rules: { r1: { limit: 11, tag: "keep" }, r2: { limit: 22, tag: "keep" } },
});
const set = (path, value) => ({ op: "set", path, value });
const decisions = (s) =>
  s.review.map((item) => ({ item, action: item.canKeep ? "keep" : "discard" }));
async function setup(t) {
  const raw = scenarioForm("normal", { profiles: {}, names: [] });
  await raw.mutate(
    [set(["profiles"], { a: profile("A"), b: profile("B") }), set(["names"], ["a", "b"])],
    1,
  );
  const batches = [];
  function open(form, groups) {
    const editor = createEditor({ form: hostForm("pilot", form), fields: [], groups });
    t.after(() => editor.dispose());
    return editor;
  }
  const child = (source = raw) => open(profileForm(source, batches), groups);
  const owner = open(raw, [
    {
      id: "parents",
      label: "Profiles",
      repeat: { rows: "profiles", order: "names" },
      items: [
        {
          id: "generation",
          label: "Generation",
          type: "text",
          default: "",
          binding: { key: "generation", path: ["generation"] },
        },
      ],
    },
  ]);
  async function remove() {
    owner.removeRow("parents", "a");
    assert.equal(await owner.save(), "applied");
  }
  return { raw, child, remove, batches, profiles: () => raw.getSnapshot().user.profiles };
}

test("deleted parent blocks its cell and stale review, surviving sibling saves alone", async (t) => {
  const { child, remove, profiles, batches, raw } = await setup(t);
  const editor = child();
  editor.set(editor.target("alimit", "r1"), 41);
  editor.set(editor.target("blimit", "r1"), 42);
  await remove();
  const state = editor.getSnapshot();
  assert.deepEqual(
    state.review.map((i) => [i.id, i.kind, i.canKeep]),
    [
      ["alimit:r1", "missing", false],
      ["blimit:r1", "independent", true],
    ],
  );
  assert.equal(
    editor.resolveReview(
      state,
      state.review.map((item) => ({ item, action: "keep" })),
    ),
    false,
  );
  await raw.mutate(
    [set(["profiles", "b", "rules", "r2", "limit"], 99)],
    raw.getSnapshot().revision,
  );
  assert.equal(editor.resolveReview(state, decisions(state)), false);
  const latest = editor.getSnapshot();
  assert.ok(editor.resolveReview(latest, decisions(latest)));
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(batches, [[["profiles", "b", "rules", "r1", "limit"]]]);
  assert.deepEqual(Object.keys(profiles()), ["b"]);
  assert.equal(profiles().b.rules.r2.limit, 99);
  assert.equal(profiles().b.rules.r1.limit, 42);
});

test("replacement with the same parent and row keys cannot inherit a draft or a restore", async (t) => {
  const { child, raw, profiles, batches } = await setup(t);
  const editor = child();
  const target = editor.target("alimit", "r1");
  editor.set(target, 30);
  assert.equal(await editor.save(), "applied");
  assert.equal(editor.getSnapshot().restores.length, 1);
  editor.set(target, 31);
  const replacement = profile("new");
  replacement.rules.r1.limit = 30;
  await raw.mutate([set(["profiles", "a"], replacement)], raw.getSnapshot().revision);
  const s = editor.getSnapshot();
  assert.equal(s.review[0].canKeep, false);
  assert.ok(editor.resolveReview(s, decisions(s)));
  assert.deepEqual(editor.getSnapshot().restores, []);
  assert.equal(editor.stageRestore(editor.getSnapshot(), "alimit:r1"), false);
  assert.deepEqual(profiles().a, replacement);
  assert.equal(batches.length, 1);
});

test("same row keys can be reordered and restored independently across two editors", async (t) => {
  const { child, profiles, batches } = await setup(t);
  const local = child(),
    peer = child();
  local.moveRow("a", "r2", "r1");
  peer.moveRow("b", "r2", "r1");
  assert.equal(await peer.save(), "applied");
  const s = local.getSnapshot();
  assert.ok(local.resolveReview(s, decisions(s)));
  assert.equal(await local.save(), "applied");
  assert.deepEqual(profiles().a.order, ["r2", "r1"]);
  assert.ok(local.stageRestore(local.getSnapshot(), "@order:a"));
  assert.equal(await local.save(), "applied");
  assert.deepEqual(profiles().a.order, ["r1", "r2"]);
  assert.deepEqual(profiles().b.order, ["r2", "r1"]);
  assert.deepEqual(
    batches,
    ["b", "a", "a"].map((id) => [["profiles", id, "order"]]),
  );
});

test("inheritance and restore stay on B after A is removed", async (t) => {
  const { child, remove, profiles, batches } = await setup(t);
  const editor = child();
  editor.unset(editor.target("blimit", "r1"));
  await remove();
  const s = editor.getSnapshot();
  assert.ok(editor.resolveReview(s, decisions(s)));
  assert.equal(await editor.save(), "applied");
  assert.equal(editor.read(editor.target("blimit", "r1")), 10);
  assert.deepEqual(profiles().b.rules.r1, { tag: "keep" });
  assert.ok(editor.stageRestore(editor.getSnapshot(), "blimit:r1"));
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(profiles(), { b: profile("B") });
  assert.deepEqual(batches, Array(2).fill([["profiles", "b", "rules", "r1", "limit"]]));
});

test("lost reply and stale mirror block retries until a newer snapshot arrives", async (t) => {
  const { child, raw, batches, profiles } = await setup(t);
  let mirror = raw.getSnapshot();
  let notify;
  const editor = child({
    getSnapshot: () => mirror,
    subscribe(fn) {
      notify = fn;
      return () => {};
    },
    async mutate(ops, rev) {
      await raw.mutate(ops, rev);
      throw Error("reply lost");
    },
  });
  editor.set(editor.target("alimit", "r1"), 77);
  assert.equal(await editor.save(), "unknown");
  const s = editor.getSnapshot();
  assert.equal(s.writable, false);
  assert.equal(editor.resolveReview(s, decisions(s)), false);
  assert.equal(await editor.save(), "unknown");
  mirror = raw.getSnapshot();
  notify();
  const fresh = editor.getSnapshot();
  assert.equal(fresh.review[0].latest.value, 77);
  assert.ok(
    editor.resolveReview(
      fresh,
      fresh.review.map((item) => ({ item, action: "discard" })),
    ),
  );
  assert.equal(editor.getSnapshot().canSave, false);
  assert.equal(batches.length, 1);
  assert.equal(profiles().a.rules.r1.limit, 77);
  assert.deepEqual(profiles().b, profile("B"));
});

test("missing identity disables writes and a retired parent rejects the entire mixed batch", async (t) => {
  const { raw, remove, profiles, batches } = await setup(t);
  const adapter = profileForm(raw, batches);
  assert.ok(adapter.getSnapshot().writable);
  await remove();
  assert.deepEqual(adapter.getSnapshot().value.aorder, []);
  await raw.mutate([set(["profiles", "a"], profile("A"))], raw.getSnapshot().revision);
  const before = structuredClone(profiles());
  assert.equal(
    await adapter.mutate(
      [set(["brules", "r1", "limit"], 99), set(["arules", "r1", "limit"], 77)],
      raw.getSnapshot().revision,
    ),
    false,
  );
  assert.deepEqual(profiles(), before);
  await raw.mutate(
    [{ op: "unset", path: ["profiles", "b", "generation"] }],
    raw.getSnapshot().revision,
  );
  assert.equal(adapter.getSnapshot().writable, false);
  assert.equal(
    await adapter.mutate([set(["brules", "r1", "limit"], 99)], raw.getSnapshot().revision),
    false,
  );
  assert.deepEqual(batches, []);
});

test("a peer insertion prevents restoring a stale permutation", async (t) => {
  const { child, profiles, batches } = await setup(t);
  const local = child(),
    peer = child();
  local.moveRow("a", "r2", "r1");
  assert.equal(await local.save(), "applied");
  const old = local.getSnapshot();
  const key = peer.addRow("a");
  assert.equal(await peer.save(), "applied");
  assert.equal(local.stageRestore(old, "@order:a"), false);
  assert.equal(local.stageRestore(local.getSnapshot(), "@order:a"), false);
  assert.deepEqual(profiles().a.order, ["r2", "r1", key]);
  assert.deepEqual(profiles().b, profile("B"));
  assert.equal(batches.length, 2);
});

test("an identity gap cannot reconnect an old draft to an apparently identical parent", async (t) => {
  const { child, raw, profiles, batches } = await setup(t);
  const editor = child();
  editor.set(editor.target("alimit", "r1"), 71);
  editor.set(editor.target("blimit", "r1"), 72);
  const path = ["profiles", "a", "generation"];
  await raw.mutate([{ op: "unset", path }], raw.getSnapshot().revision);
  assert.equal(editor.getSnapshot().writable, false);
  assert.equal(await editor.save(), "refused");
  await raw.mutate([set(path, "A")], raw.getSnapshot().revision);
  const state = editor.getSnapshot();
  assert.deepEqual(
    state.review.map((item) => item.canKeep),
    [false, true],
  );
  assert.ok(editor.resolveReview(state, decisions(state)));
  assert.equal(await editor.save(), "applied");
  assert.deepEqual(profiles().a, profile("A"));
  assert.equal(profiles().b.rules.r1.limit, 72);
  assert.deepEqual(batches, [[["profiles", "b", "rules", "r1", "limit"]]]);
});

test("malformed profile collections do not throw or allow writes", async () => {
  for (const profiles of [undefined, null, [], { a: null }, { b: { generation: "  " } }]) {
    const adapter = profileForm({
      getSnapshot: () => ({ status: "ready", revision: 1, writable: true, value: { profiles } }),
      mutate: () => assert.fail("unexpected write"),
    });
    assert.equal(adapter.getSnapshot().writable, false);
    assert.equal(await adapter.mutate([set(["arules", "r1", "limit"], 77)], 1), false);
  }
});

test("duplicate host echoes preserve review choices but changed data or access invalidates them", async (t) => {
  const { raw, child, remove } = await setup(t);
  let notify, override;
  const editor = child({
    ...raw,
    getSnapshot: () => structuredClone(override ?? raw.getSnapshot()),
    subscribe(fn) {
      notify = fn;
      return raw.subscribe(fn);
    },
  });
  editor.set(editor.target("alimit", "r1"), 41);
  editor.set(editor.target("blimit", "r1"), 42);
  await remove();
  const review = editor.getSnapshot();
  notify();
  assert.equal(editor.getSnapshot(), review);
  override = structuredClone(raw.getSnapshot());
  override.value.profiles.b.rules.r1.limit = 88;
  notify();
  const changed = editor.getSnapshot();
  assert.notEqual(changed, review);
  assert.equal(editor.resolveReview(review, decisions(review)), false);
  override.writable = false;
  notify();
  assert.equal(editor.getSnapshot().writable, false);
  assert.equal(editor.resolveReview(changed, decisions(changed)), false);
});
