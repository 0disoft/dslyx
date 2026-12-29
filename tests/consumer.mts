// Exercise the same entry points a strict NodeNext consumer resolves.
import * as React from "react";
import { createI18n } from "dslyx/i18n";
import { createEditor, callbackForm } from "dslyx/settings";
import { definePages } from "dslyx/pages";
import { renderSelect, createFormUI, createLanguageUI, createSettingsUI } from "dslyx/react";
import { registerSurfaces, type SlotContext } from "dslyx/host";
import { clientDeps } from "dslyx/tsdown";
import { createGenerator } from "dslyx/generate";
import { planInteger } from "dslyx/integer";
const integer = planInteger(
  { id: "days", type: "number", integer: true, min: 1, max: 30, default: 7 },
  "schemastery-volatile",
);
if (integer.status === "ready") integer.schema.trim();
else integer.reason.trim();
const generator = createGenerator(".");
const plan = generator.run();
const changed: number = plan.written;
for (const surface of plan.surfaces) {
  if (surface.kind === "settings") surface.namespace.toLowerCase();
  if (surface.kind !== "main") surface.label.trim();
}
const directories: string[] = generator.watch().watchDirs;
declare const ctx: SlotContext;
const store = createI18n({ pluginId: "example", aliases: { "ko-KR": "ko" } });
const initial = { status: "ready" as const, revision: 1, value: { limit: 1 }, writable: true };
const form = callbackForm("demo", initial, async ({ revision }) => ({
  outcome: "applied",
  snapshot: { ...initial, revision: revision + 1 },
}));
const editor = createEditor({
  form,
  fields: [{ id: "limit", binding: { key: "limit", path: ["limit"] }, type: "number", min: 1 }],
});
const { Field, Review } = createFormUI(React);
const { LanguagePicker } = createLanguageUI(React);
const pages = definePages([
  {
    id: "demo",
    label: "Demo",
    categories: [{ id: "a", label: "A", items: [{ id: "limit", label: "Limit" }] }],
  },
]);
createSettingsUI(React).registerPages(ctx, {
  pages,
  store,
  options: () => ({
    renderItem: ({ item, controlId }) =>
      React.createElement(Field, { target: editor.target(item.id), controlId, editor, store }),
    actions: ({ locate }) => React.createElement(Review, { store, editor, locate }),
  }),
});
registerSurfaces(ctx, {
  id: "picker",
  settings: () => React.createElement(LanguagePicker, { store }),
});
declare const reactSlots: SlotContext<React.ReactNode>;
registerSurfaces(reactSlots, {
  id: "react-picker",
  settings: () => React.createElement(LanguagePicker, { store }),
});
clientDeps.alwaysBundle[0].test("dslyx/react");
// @ts-expect-error select requires options
createEditor({ form, fields: [{ id: "x", binding: { key: "x", path: ["x"] }, type: "select" }] });
// @ts-expect-error unsupported language target
createI18n({ pluginId: "test", aliases: { fr: "zz" } });
const reviewed = editor.getSnapshot();
if (reviewed.review) {
  editor.resolveReview(
    reviewed,
    reviewed.review.map((item) => ({ item, action: "discard" })),
  );
}
for (const item of reviewed.restores ?? []) {
  if (!item.changed) editor.stageRestore(reviewed, item.id);
}

const currency: React.ReactNode = renderSelect(React, {
  "aria-label": "Display currency",
  value: "USD",
  options: [{ value: "USD", label: "US dollar" }],
  onChange: (value) => value.toUpperCase(),
});
