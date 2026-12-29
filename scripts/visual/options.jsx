import React from "react";
import { createRoot } from "react-dom/client";
import { createLanguageUI, createFormUI } from "../../src/react.mjs";
import { createI18n } from "../../src/i18n.mjs";
import { createFlatEditor, flatCallbackForm } from "../../src/settings.mjs";
import { starterStyles } from "../../src/starter.mjs";

const { LanguagePicker } = createLanguageUI(React);
const { Field } = createFormUI(React);
const store = createI18n({ pluginId: "options", storage: null });
const options = ["", "KRW", "USD"].map((value) => ({ value, label: value || "Auto" }));
const base = { currency: "KRW", legacy: "retired" };
const editor = createFlatEditor({
  fields: Object.keys(base).map((id) => ({ id, type: "select", options })),
  form: flatCallbackForm({ status: "ready", revision: 1, writable: true, user: {}, base, value: base },
    () => { throw Error("Unexpected write"); }),
});

createRoot(document.getElementById("host")).render(
  <section className="dslyx-starter">
    <style>{starterStyles}</style>
    <LanguagePicker store={store} />
    {Object.keys(base).map((id) => (
      <Field key={id} controlId={id} id={id} editor={editor} store={store} />
    ))}
    <select id="custom"><option style={{ color: "red" }}>Custom</option></select>
  </section>,
);
