import assert from "node:assert/strict";
import test from "node:test";
import { createEditor, hostForm } from "dslyx/settings";
import { scenarioForm } from "../playground/scenario.mjs";
import { validateCategories } from "../src/categories.mjs";
import { visibleCategories } from "../src/pages.mjs";
import { expandRows } from "../src/row-ui.mjs";
import { makeGroups, profileForm } from "../scripts/pilot/profile-form.mjs";
import { projection } from "../scripts/pilot/projection.mjs";

test("local conditions, discard and conflicting snapshots match full profile expansion", async (t) => {
  const groups = makeGroups(["a", "b"]);
  for (const group of groups) {
    const key = group.id + "enabled";
    group.items[0].when = { key };
    group.items.push({
      id: key,
      label: key,
      type: "toggle",
      default: true,
      binding: { key, path: ["enabled"] },
    });
  }
  const categories = validateCategories(groups);
  const raw = scenarioForm("normal", { profiles: {} });
  const profile = {
    generation: "initial",
    order: ["r1"],
    rules: { r1: { enabled: true, limit: 11 } },
  };
  await raw.mutate(
    [{ op: "set", path: ["profiles"], value: { a: profile, b: structuredClone(profile) } }],
    1,
  );
  const form = profileForm(raw);
  const expanded = [];
  const cache = projection(true, categories, (id) => expanded.push(id));
  t.after(form.subscribe(cache.invalidate));
  const editor = createEditor({ form: hostForm("pilot", form), fields: [], groups: categories });
  t.after(() => editor.dispose());
  let locale = { locale: "en" };
  const store = { getSnapshot: () => locale, t: (key) => key };
  const expand = (group) => expandRows(group, editor, store);
  function draw(expected) {
    expanded.length = 0;
    const partial = cache.wrap({ store, expand }, editor);
    const visible = (fn) =>
      visibleCategories({ categories: categories.map(fn) }, editor.getSnapshot().values);
    const actual = visible(partial.expand);
    assert.deepEqual(actual, visible(expand));
    assert.deepEqual(expanded, expected);
    return actual.map((group) => group.items.map((item) => item.id));
  }
  const initial = draw(["a", "b"]);
  draw([]);
  editor.set(editor.target("aenabled", "r1"), false);
  const hidden = draw(["a"]);
  assert.ok(!hidden[0].includes("alimit:r1"));
  assert.deepEqual(hidden[1], initial[1]);
  editor.discard();
  assert.deepEqual(draw(["a"]), initial);
  locale = { locale: "ko" };
  draw(["a", "b"]);
  editor.set(editor.target("alimit", "r1"), 32);
  draw(["a"]);
  editor.set(editor.target("blimit", "r1"), 38);
  draw(["b"]);
  editor.set(editor.target("alimit", "r1"), 11);
  draw(["a"]);
  editor.set(editor.target("blimit", "r1"), 39);
  draw(["b"]);
  await raw.mutate([{ op: "unset", path: ["profiles", "b"] }], 2);
  const missing = draw(["a", "b"]);
  assert.ok(!missing[1].includes("blimit:r1"));
  assert.equal(editor.getSnapshot().review[0].kind, "missing");
});

test("unknown scope, host notifications and lock changes invalidate cached controls", () => {
  const groups = makeGroups(["a", "b"]);
  const cache = projection(true, groups);
  const locale = { locale: "en" };
  const store = { getSnapshot: () => locale };
  const view = { status: "ready", writable: true, currentRevision: 1, changes: [] };
  const editor = { getSnapshot: () => ({ ...view }) };
  const props = { store, expand: (group) => group, renderItem: () => ({}) };
  function draw() {
    const panel = cache.wrap(props, editor);
    return groups.map((group) =>
      panel.renderItem({ category: panel.expand(group), controlId: group.id }),
    );
  }
  const initial = draw();
  view.changes = [{ target: { key: "alimit", row: "r1" } }];
  const edited = draw();
  assert.notEqual(initial[0], edited[0]);
  assert.equal(initial[1], edited[1]);
  view.changes = [{ target: { key: "ambiguous" } }];
  const unknown = draw();
  assert.notEqual(edited[1], unknown[1]);
  view.changes = [];
  cache.invalidate();
  const refreshed = draw();
  assert.notEqual(unknown[1], refreshed[1]);
  view.pending = true;
  const pending = draw();
  assert.notEqual(refreshed[1], pending[1]);
  view.pending = false;
  assert.notEqual(pending[1], draw()[1]);
});
