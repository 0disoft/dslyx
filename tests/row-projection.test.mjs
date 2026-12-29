import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createEditor, hostForm } from "dslyx/settings";
import { validateCategories, persistent } from "../src/starter.mjs";
import { rowProjection } from "../src/row-projection.mjs";
import { expandRows } from "../src/row-ui.mjs";
import { visibleCategories } from "../src/pages.mjs";
import { scenarioForm } from "../playground/scenario.mjs";

const definitions = ["a", "b"].map((id) => ({
  id,
  label: id,
  repeat: { rows: id + "rows", order: id + "order" },
  items: [
    {
      id: id + "on",
      label: "enabled",
      type: "toggle",
      default: true,
      binding: { key: id + "flag", path: ["on"] },
    },
    {
      id: id + "score",
      label: "score",
      type: "number",
      default: 1,
      when: { key: id + "flag" },
      binding: { key: id + "number", path: ["score"] },
    },
  ],
}));
const groups = validateCategories(definitions);
const page = { id: "demo", label: "Demo", categories: groups };
const data = {
  arows: { r1: { on: true, score: 1 }, r2: { on: true, score: 2 } },
  aorder: ["r1", "r2"],
  brows: { r1: { on: true, score: 3 } },
  border: ["r1"],
};

test("standard projection matches full output for edits, sibling conditions, locks and peer snapshots", (t) => {
  let notify,
    locale = { locale: "en" };
  const raw = {
    status: "ready",
    revision: 1,
    writable: true,
    base: {},
    value: structuredClone(data),
    user: structuredClone(data),
  };
  const editor = createEditor({
    fields: [],
    groups,
    form: hostForm("demo", {
      getSnapshot: () => structuredClone(raw),
      subscribe(fn) {
        notify = fn;
        return () => {};
      },
    }),
  });
  t.after(editor.dispose);
  const store = { getSnapshot: () => locale, t: (key) => locale.locale + key };
  const cache = rowProjection(editor, store);
  const expand = (group) => expandRows(group, editor, store);
  function check(expected) {
    const view = editor.getSnapshot();
    const changed = new Set(view.changes.map((c) => c.id));
    const expanded = [];
    const result = cache.project(
      page,
      (group) => {
        expanded.push(group.id);
        return expand(group);
      },
      view,
      changed,
    );
    assert.deepEqual(expanded, expected);
    assert.deepEqual(
      result.categories,
      visibleCategories({ ...page, categories: groups.map(expand) }, view.values),
    );
    const nodes = new Map();
    for (const group of result.categories) {
      assert.equal(
        result.counts.get(group),
        Number(changed.has("@order:" + group.id)) +
          group.items.filter((item) => changed.has(item.id)).length,
      );
      for (const item of group.items)
        nodes.set(
          item.id,
          result.row(item, item.id, () => ({})),
        );
    }
    return nodes;
  }
  const first = check(["a", "b"]);
  editor.set(editor.target("ascore", "r1"), 99);
  const edit = check([]);
  assert.notEqual(first.get("ascore:r1"), edit.get("ascore:r1"));
  assert.equal(first.get("ascore:r2"), edit.get("ascore:r2"));
  assert.equal(first.get("bscore:r1"), edit.get("bscore:r1"));
  editor.set(editor.target("aon", "r1"), false);
  assert.ok(!check([]).has("ascore:r1"));
  editor.discard();
  assert.ok(check([]).has("ascore:r1"));
  editor.moveRow("a", "r2", "r1");
  check(["a"]);
  editor.discard();
  const before = check(["a"]);
  editor.set(editor.target("ascore", "r1"), 24);
  raw.revision++;
  raw.value.arows.r1.score = 30;
  raw.user.arows.r1.score = 30;
  notify();
  const conflict = check([]);
  assert.notEqual(before.get("@add:b"), conflict.get("@add:b"));
  assert.equal(editor.getSnapshot().review[0].latest.value, 30);
  raw.value.brows.r1.on = false;
  notify();
  assert.ok(!check([]).has("bscore:r1"));
  raw.base = { brows: { r1: { on: false, score: 3 } } };
  notify();
  check(["b"]);
  raw.value.aorder.reverse();
  notify();
  check(["a"]);
  delete raw.value.arows.r2;
  raw.value.aorder = ["r1"];
  notify();
  assert.ok(!check(["a"]).has("ascore:r2"));
  raw.writable = false;
  notify();
  check(["a", "b"]);
  locale = { locale: "ko" };
  check(["a", "b"]);
  cache.invalidate();
  check(["a", "b"]);
});

test("custom renderers always bypass experimental row reuse", (t) => {
  let Panel;
  const form = scenarioForm("normal", data);
  const ctx = {
    configForms: { get: () => form },
    effect(setup) {
      t.after(setup());
    },
    locale: { getLocale: () => ({ active: "en" }), subscribe: () => () => {} },
    slots: {
      inject: (_, run) => run(),
      register: (_, view) => {
        Panel = view;
      },
    },
  };
  let calls = 0;
  persistent(
    ctx,
    React,
    "demo",
    definitions,
    {},
    () => {
      calls++;
    },
    "demo",
    { experimentalRows: true },
  );
  function View() {
    const element = Panel();
    assert.equal(element.props.projectRows, undefined);
    return element;
  }
  renderToStaticMarkup(React.createElement(View));
  assert.equal(calls, 6);
});

test("row expansion translates each column once per render and refreshes localized labels", (t) => {
  const editor = createEditor({
    fields: [],
    groups,
    form: hostForm("demo", scenarioForm("normal", data)),
  });
  t.after(editor.dispose);
  const calls = [];
  let locale = "ko";
  const store = {
    t(key) {
      calls.push(key);
      return locale + "-" + key;
    },
  };
  for (locale of ["ko", "en"]) {
    calls.length = 0;
    const { items } = expandRows(groups[0], editor, store);
    assert.deepEqual(calls.filter((key) => key === "enabled" || key === "score"), ["enabled", "score"]);
    const scores = items.filter((item) => item.id.startsWith("ascore:"));
    assert.deepEqual(scores.map((item) => item.display), [locale + "-score · r1", locale + "-score · r2"]);
    assert.deepEqual(scores.map((item) => item.when), ["aon:r1", "aon:r2"]);
  }
});
