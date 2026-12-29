import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createI18n } from "dslyx/i18n";
import { createFormUI, renderSelect } from "dslyx/react";
import { flatCallbackForm as callbackForm, createFlatEditor as createEditor } from "dslyx/settings";

const { Field, Review } = createFormUI(React);

function setup(t, field, value) {
  const form = callbackForm(
    { status: "ready", writable: true, revision: 1, value: { [field.id]: value } },
    () => ({ ok: false }),
  );
  const store = createI18n({ pluginId: "form-test", storage: null });
  const editor = createEditor({ form, fields: [field] });
  t.after(() => {
    editor.dispose();
    store.dispose();
  });
  return { editor, store, id: field.id, controlId: "input" };
}

test("untranslated validation codes render as text even for Object prototype names", (t) => {
  const props = setup(t, { id: "note", type: "text", validate: (value) => value }, "");
  for (const code of ["__proto__", "constructor", "toString"]) {
    props.editor.set("note", code);
    assert.equal(props.editor.getSnapshot().canSave, false);
    const field = renderToStaticMarkup(React.createElement(Field, props));
    const review = renderToStaticMarkup(React.createElement(Review, props));
    assert.ok(field.includes('id="input-error">' + code + "</div>"));
    assert.match(review, new RegExp('class="dslyx-issue"[^>]*>' + code + "</span>"));
  }
});

test("a retired selection remains distinct from the first valid option until edited", (t) => {
  const field = {
    id: "tone",
    type: "select",
    options: [
      { value: "plain", label: "Plain" },
      { value: "", label: "Default" },
    ],
  };
  for (const old of ["common.save", undefined]) {
    const props = setup(t, field, old);
    const initial = renderToStaticMarkup(React.createElement(Field, props));
    assert.match(initial, /<option [^>]*disabled=""[^>]*selected="">(common.save|—)<\/option>/);
    assert.match(initial, /style="color:GrayText;background-color:Canvas"/);
    assert.equal(props.editor.getSnapshot().changes.length, 0);
    props.editor.set("tone", "plain");
    assert.ok(props.editor.getSnapshot().canSave);
    const review = renderToStaticMarkup(React.createElement(Review, props));
    assert.ok(review.includes(">" + (old ?? "—") + "</span>"));
    props.editor.set("tone", "");
    const empty = renderToStaticMarkup(React.createElement(Field, props));
    assert.match(empty, /<option value="" style="color:CanvasText;background-color:Canvas" selected="">Default<\/option>/);
    assert.ok(!empty.includes("disabled"));
  }
});

test("built-in field subscriptions skip unrelated edits but track ownership and save state", async (t) => {
  const value = { note: "old", other: "initial" };
  const initial = { status: "ready", writable: true, revision: 1, value, user: {} };
  const form = callbackForm(initial, () => ({ ok: false }));
  const fields = Object.keys(value).map((id) => ({ id, type: "text", label: id }));
  const editor = createEditor({ form, fields });
  const store = createI18n({ pluginId: "subscription-test", storage: null });
  t.after(editor.dispose);
  t.after(store.dispose);
  let read;
  const ui = createFormUI({
    ...React,
    useSyncExternalStore(subscribe, snapshot, serverSnapshot) {
      read = snapshot;
      return React.useSyncExternalStore(subscribe, snapshot, serverSnapshot);
    },
  });
  renderToStaticMarkup(React.createElement(ui.Field, { editor, store, id: "note", controlId: "n" }));
  const first = read();
  editor.set("other", "changed");
  assert.equal(read(), first);
  editor.discard();
  form.accept({ ...initial, revision: 2, user: { note: "old" } });
  const owned = read();
  assert.notEqual(owned, first);
  editor.set("note", "new");
  const edited = read();
  assert.notEqual(edited, owned);
  const saving = editor.save();
  const pending = read();
  assert.notEqual(pending, edited);
  assert.equal(await saving, false);
  const refused = read();
  assert.notEqual(refused, pending);
  editor.set("other", "changed");
  assert.notEqual(read(), refused);
  const cleared = read();
  editor.set("other", "again");
  assert.equal(read(), cleared);
});

test("standalone select keeps the caller's value, markup and write boundary", () => {
  const changes = [];
  const props = {
    id: "currency",
    className: "owner",
    "aria-label": "Display currency",
    "aria-describedby": "rate",
    value: "",
    options: [
      { value: "", label: "Automatic" },
      { value: "_", label: "Other" },
      { value: "KRW", label: "Won" },
    ],
    onChange: (value) => changes.push(value),
  };
  const select = renderSelect(React, props);
  const html = renderToStaticMarkup(select);
  assert.match(html, /^<select id="currency" class="owner" aria-label="Display currency" aria-describedby="rate"/);
  assert.match(html, /<option value="" style="color:CanvasText;background-color:Canvas" selected="">Automatic/);
  assert.doesNotMatch(html, /button|<style|disabled/);
  const missing = renderSelect(React, { ...props, value: undefined, disabled: true });
  assert.equal(missing.props.disabled, true);
  assert.equal(missing.props.value, "__");
  assert.match(renderToStaticMarkup(missing), /<option value="__" disabled=""[^>]*selected="">—/);
  assert.deepEqual(changes, []);
  select.props.onChange({ currentTarget: { value: "KRW" } });
  assert.deepEqual(changes, ["KRW"]);
  assert.equal(renderSelect(React, props).props.value, "");
});

test("native number steps use the same integer bounds as the host and editor", (t) => {
  const field = { id: "limit", type: "number", integer: true, min: -1.5, max: 2.5 };
  const render = (props) => renderToStaticMarkup(React.createElement(Field, props));
  const props = setup(t, field, 0);
  assert.match(render(props), /min="-1" max="2" step="1"/);
  props.editor.set("limit", "1");
  assert.equal(props.editor.getSnapshot().canSave, true);
  props.editor.set("limit", "1.5");
  assert.equal(props.editor.getSnapshot().errors.limit, "integer");
  props.editor.set("limit", "3");
  assert.match(render(props), /\(-1 – 2\)/);

  const decimal = setup(t, { ...field, integer: false }, 0);
  assert.match(render(decimal), /min="-1.5" max="2.5" step="any"/);
  const open = setup(t, { ...field, min: undefined, max: undefined }, 0);
  assert.doesNotMatch(render(open), / (min|max)=/);
});
