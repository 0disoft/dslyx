import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createI18n } from "dslyx/i18n";
import { createFormUI } from "dslyx/react";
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
    assert.equal(props.editor.getSnapshot().changes.length, 0);
    props.editor.set("tone", "plain");
    assert.ok(props.editor.getSnapshot().canSave);
    const review = renderToStaticMarkup(React.createElement(Review, props));
    assert.ok(review.includes(">" + (old ?? "—") + "</span>"));
    props.editor.set("tone", "");
    const empty = renderToStaticMarkup(React.createElement(Field, props));
    assert.match(empty, /<option value="" selected="">Default<\/option>/);
    assert.ok(!empty.includes("disabled"));
  }
});
