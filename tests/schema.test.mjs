import assert from "node:assert/strict";
import { test } from "node:test";
import z from "@deepseek-ai/schemastery";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createConfig } from "../src/schema.mjs";
import { persistent } from "../src/starter.mjs";
import { flatCallbackForm as callbackForm, createFlatEditor as createEditor } from "dslyx/settings";
import { categories, messages } from "../templates/definition.mjs";

function setup(t, definitions) {
  const Config = createConfig(z, definitions);
  const value = Object.fromEntries(Object.entries(Config({})).map(([id, ref]) => [id, ref.get()]));
  const form = callbackForm({ status: "ready", revision: 1, writable: true, value }, () =>
    assert.fail(),
  );
  const editor = createEditor({ form, fields: definitions.flatMap((group) => group.items) });
  t.after(() => editor.dispose());
  return { Config, editor, value };
}

test("one definition drives defaults and scalar boundaries in both host and editor", (t) => {
  for (const max of [100, 200]) {
    const definition = structuredClone(categories);
    definition.flatMap((c) => c.items).find((item) => item.id === "limit").max = max;
    const { Config, editor, value } = setup(t, definition);
    assert.deepEqual(value, { enabled: false, limit: 10, note: "", mode: "auto" });
    for (const [id, valid, invalid] of [
      ["limit", [1, max], [0, 1.5, max + 1]],
      ["enabled", [true], ["false", 1]],
      ["note", ["한".repeat(80)], ["한".repeat(81), false]],
      ["mode", ["manual"], ["unknown", 0]],
    ]) {
      for (const input of valid) {
        editor.set(id, input);
        assert.equal(editor.getSnapshot().canSave, true);
        assert.equal(Config({ [id]: input })[id].get(), input);
        editor.discard();
      }
      for (const input of invalid) {
        editor.set(id, input);
        assert.ok(editor.getSnapshot().errors[id]);
        assert.equal(editor.getSnapshot().canSave, false);
        assert.throws(() => Config({ [id]: input }), new RegExp(id));
        editor.discard();
      }
    }
  }
});

const group = (...items) => [
  {
    id: "page",
    label: "Page",
    items: items.map((f) => ({ ...f, binding: { key: f.id, path: [f.id] } })),
  },
];
test("integer steps with fractional lower bounds and required text agree", (t) => {
  const { Config, editor } = setup(
    t,
    group(
      { id: "n", label: "N", type: "number", min: -1.5, max: 2.5, integer: true, default: 0 },
      { id: "s", label: "S", type: "text", required: true, default: "ok" },
    ),
  );
  assert.equal(Config({ n: -1 }).n.get(), -1);
  editor.set("n", -1);
  assert.equal(editor.getSnapshot().canSave, true);
  for (const [id, input] of [
    ["n", 1.5],
    ["s", "  "],
  ]) {
    editor.set(id, input);
    assert.ok(editor.getSnapshot().errors[id]);
    assert.throws(() => Config({ [id]: input }), new RegExp(id));
  }
});

test("shared fields reject missing or invalid defaults, collisions and unsupported validation", () => {
  const field = { id: "flag", label: "Flag", type: "toggle", default: false };
  for (const bad of [
    { type: "toggle", default: undefined },
    { type: "number", integer: true, default: 0.1 },
    { type: "text", required: true, default: " " },
    { type: "select", options: [{ value: "a", label: "A" }], default: "b" },
  ])
    assert.throws(() => createConfig(z, group({ ...field, ...bad })), /Invalid default for flag/);
  assert.throws(() => createConfig(z, group({ ...field, integer: "false" })), /integer flag/);
  assert.throws(() => createConfig(z, group({ ...field, required: true })), /required flag/);
  assert.throws(() => createConfig(z, group(field, field)), /duplicate id: flag/);
  assert.throws(() => createConfig(z, group(field), { flag: z.string() }), /collision: flag/);
  assert.throws(
    () => createConfig(z, group({ ...field, validate: () => undefined })),
    /validators/,
  );
  assert.throws(() => createConfig(z, group({ ...field, type: "custom" })), /Unsupported/);
});

test("host-only keys stay outside the panel and an optional renderer can reuse Field", (t) => {
  const Config = createConfig(z, categories, { internal: z.string().default("host-only") });
  assert.equal(Config({}).internal, "host-only");
  const form = callbackForm(
    {
      status: "ready",
      revision: 1,
      writable: true,
      value: { enabled: true, limit: 42, mode: "auto", note: "", internal: "host-only" },
    },
    () => assert.fail(),
  );
  let Panel;
  const ctx = {
    configForms: { get: () => form },
    effect(setup) {
      t.after(setup());
    },
    locale: { getLocale: () => ({ active: "ko" }), subscribe: () => () => {} },
    slots: {
      inject: (_, setup) => setup(),
      register: (_, view) => {
        Panel = view;
      },
    },
  };
  persistent(
    ctx,
    React,
    "dsh-test",
    categories,
    messages,
    ({ item, editor, store, controlId, Field }) =>
      item.id === "limit"
        ? React.createElement(
            "section",
            { lang: "ko" },
            React.createElement(Field, {
              editor,
              store,
              controlId,
              target: editor.target(item.id),
            }),
          )
        : undefined,
  );
  const html = renderToStaticMarkup(React.createElement(Panel));
  assert.match(html, /<section lang="ko">.*value="42"/);
  assert.match(html, /한도/);
  assert.match(html, /수동/);
  assert.match(html, /메모/);
  assert.doesNotMatch(html, /host-only|internal/);
});

test("shared visibility conditions refer to declared toggles", () => {
  const field = { id: "note", label: "Note", type: "text", default: "" };
  for (const when of [{ key: "unknown" }, { key: "note" }]) {
    assert.throws(() => createConfig(z, group({ ...field, when })), /toggle ID for note.when/);
    assert.throws(() => createConfig(z, [{ ...group(field)[0], when }]), /toggle ID for page.when/);
  }
});

test("storage paths cannot be both a field and a group in either declaration order", () => {
  const field = (id, path) => ({
    id,
    label: id,
    type: "number",
    default: 4,
    binding: { key: id, path },
  });
  const config = (items) => createConfig(z, [{ id: "general", label: "General", items }]);
  const parent = field("parent", ["prefs"]);
  const size = field("size", ["prefs", "size"]);
  assert.throws(() => config([parent, size]), /Overlapping storage path for size/);
  assert.throws(() => config([size, parent]), /Overlapping storage path for parent/);
  const Config = config([field("width", ["prefs", "width"]), size]);
  const { prefs } = Config({ prefs: { width: 8, size: 12 } });
  assert.equal(prefs.width.get(), 8);
  assert.equal(prefs.size.get(), 12);
});
