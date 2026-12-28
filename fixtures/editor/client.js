import { createI18n } from "dslyx/i18n";
import { flatCallbackForm as callbackForm, createFlatEditor as createEditor } from "dslyx/settings";
import { createFormUI, createSettingsUI } from "dslyx/react";

const fields = [
  { id: "enabled", label: "Use instructions", type: "toggle" },
  {
    id: "tone",
    label: "Tone",
    type: "select",
    options: [
      { value: "plain", label: "Plain" },
      { value: "formal", label: "Formal" },
    ],
  },
  { id: "budget", label: "Budget", type: "number", integer: true, min: 100, max: 1000 },
  { id: "note", label: "Instruction", type: "text", required: true, maxLength: 60, when: "enabled" },
];
const preview = { id: "preview", label: "Live preview", type: "custom" };
const page = {
  id: PLUGIN_ID,
  label: "Writing preferences",
  categories: [{ id: "style", label: "Style", items: [...fields, preview] }],
};

window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { SettingsPage } = createSettingsUI(React);
    const { Field, Review, useEditor } = createFormUI(React);
    return {
      name: PLUGIN_ID,
      inject: ["slots", "configForms", "locale"],
      apply(ctx) {
        const store = createI18n({ pluginId: PLUGIN_ID, host: ctx.locale });
        const form = ctx.configForms.get(PLUGIN_ID);
        const editor = createEditor({ form, fields });
        let writes = 0;
        const callback = callbackForm(
          {
            status: "ready",
            writable: true,
            revision: 0,
            value: { preview: false },
            user: {},
            base: { preview: false },
          },
          async (ops, revision) => {
            writes++;
            await new Promise((resolve) => setTimeout(resolve, 100));
            if (writes === 1) throw Object.assign(Error("Simulated failure"), { field: "preview" });
            if (revision !== callback.getSnapshot().revision)
              return { ok: false, snapshot: callback.getSnapshot() };
            const value = { preview: ops[0].op === "set" && ops[0].value };
            return {
              ok: true,
              snapshot: {
                ...callback.getSnapshot(),
                revision: revision + 1,
                value,
                user: ops[0].op === "set" ? value : {},
              },
            };
          },
        );
        const instant = createEditor({ form: callback, fields: [preview], mode: "immediate" });
        ctx.effect(() => () => {
          editor.dispose();
          instant.dispose();
          store.dispose();
        });
        function Panel() {
          const state = useEditor(editor);
          const local = useEditor(instant);
          return h(SettingsPage, {
            page,
            store,
            flags: { enabled: state.values.enabled },
            renderItem: ({ item, controlId }) =>
              h(Field, {
                editor: item === preview ? instant : editor,
                store,
                id: item.id,
                controlId,
                render: ({ props, value, set }) =>
                  h(
                    "button",
                    { ...props, type: "button", "aria-pressed": value, onClick: () => set(!value) },
                    value ? "On" : "Off",
                  ),
              }),
            actions: ({ locate }) =>
              h(
                React.Fragment,
                null,
                h(Review, { editor: instant, store }),
                h(Review, { editor, store, locate }),
                h(
                  "output",
                  { hidden: true, "data-testid": "accepted" },
                  JSON.stringify(form.getSnapshot().value),
                ),
                h(
                  "output",
                  { hidden: true, "data-testid": "callback" },
                  local.currentRevision + " / " + writes,
                ),
                h(
                  "button",
                  {
                    hidden: true,
                    type: "button",
                    "data-testid": "external",
                    onClick: () => form.set("note", "Other editor"),
                  },
                  "Simulate another editor",
                ),
              ),
          });
        }
        ctx.slots.inject("settings.section", () =>
          ctx.slots.register(
            {
              name: "settings.section",
              id: PLUGIN_ID,
              order: 90,
              label: () => "Writing preferences",
            },
            Panel,
          ),
        );
      },
    };
  },
});
