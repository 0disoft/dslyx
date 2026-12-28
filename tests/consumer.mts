// Exercise the same entry points a strict NodeNext consumer resolves.
import * as React from "react";
import { createI18n } from "dslyx/i18n";
import { createEditor, callbackForm } from "dslyx/settings";
import { definePages } from "dslyx/pages";
import { createFormUI, createLanguageUI, createSettingsUI } from "dslyx/react";
import { registerSurfaces, type SlotContext } from "dslyx/host";
import { clientDeps } from "dslyx/tsdown";
declare const ctx: SlotContext;
const store = createI18n({ pluginId: "example", aliases: { "ko-KR": "ko" } });
const initial = { status: "ready" as const, revision: 1, value: { limit: 1 }, writable: true };
const form = callbackForm(initial, async (ops, revision) => ({
  ok: true,
  snapshot: { ...initial, revision: revision + 1 },
}));
const editor = createEditor({ form, fields: [{ id: "limit", type: "number", min: 1 }] });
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
      React.createElement(Field, { id: item.id, controlId, editor, store }),
    actions: ({ locate }) => React.createElement(Review, { store, editor, locate }),
  }),
});
registerSurfaces(ctx, { id: "picker", settings: () => React.createElement(LanguagePicker, { store }) });
clientDeps.alwaysBundle[0].test("dslyx/react");
// @ts-expect-error select requires options
createEditor({ form, fields: [{ id: "x", type: "select" }] });
// @ts-expect-error unsupported language target
createI18n({ pluginId: "test", aliases: { fr: "zz" } });
