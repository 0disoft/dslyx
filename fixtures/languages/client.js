import { createI18n } from "dslyx/i18n";
import { createLanguageUI } from "dslyx/react";

// The harness passes a different id into each independent plugin bundle.
window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { useLanguage, LanguagePicker } = createLanguageUI(React);
    return {
      name: PLUGIN_ID,
      inject: ["slots", "locale"],
      apply(ctx) {
        const host = ctx.locale;
        const report = (type) =>
          window.dispatchEvent(
            new CustomEvent("language-fixture", {
              detail: {
                type,
                id: PLUGIN_ID,
                active: host.getLocale().active,
                languages: host.getLocale().locales.map((item) => item.id),
              },
            }),
          );
        let store;
        ctx.effect(() => {
          report("before");
          store = createI18n({
            pluginId: PLUGIN_ID,
            host,
            registerLanguages: true,
            messages: { ko: { "common.save": "설정 저장" } },
          });
          report("mounted");
          return () => {
            store.dispose();
            report("removed");
          };
        });
        function Review() {
          useLanguage(store);
          return h("output", null, store.t("common.settings"));
        }
        function Panel() {
          const { locale } = useLanguage(store);
          const [instruction, setInstruction] = React.useState("en");
          return h(
            "section",
            { "aria-label": PLUGIN_ID, lang: locale },
            h(LanguagePicker, { store }),
            h("output", null, store.t("common.save")),
            // Test-only host control, intentionally separate from the plugin picker.
            ...["fr", "en"].map((id) =>
              h("button", { key: id, onClick: () => host.setLocale(id) }, "Host " + id),
            ),
            PLUGIN_ID === "dslyx-breeder" && h("p", { role: "status" }, store.t("common.enabled")),
            PLUGIN_ID === "dslyx-blindspot" &&
              h(
                "select",
                {
                  "aria-label": "Instruction",
                  value: instruction,
                  onChange: (event) => setInstruction(event.target.value),
                },
                h("option", { value: "en" }, "English"),
                h("option", { value: "ja" }, "日本語"),
              ),
          );
        }
        if (PLUGIN_ID === "dslyx-diet") {
          ctx.slots.inject("settings.section", () =>
            ctx.slots.register(
              {
                name: "settings.section",
                id: "dslyx-review",
                order: 91,
                label: () => "dslyx-review",
              },
              Review,
            ),
          );
        }
        ctx.slots.inject("settings.section", () =>
          ctx.slots.register(
            {
              name: "settings.section",
              id: PLUGIN_ID,
              order: 90,
              label: () => PLUGIN_ID,
            },
            Panel,
          ),
        );
      },
    };
  },
});
