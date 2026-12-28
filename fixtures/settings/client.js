window.__ModuleLoader__.load({
  id: "dslyx-settings",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const copy = {
      en: ["General", "Details", "Show hints", "Preview"],
      ko: ["일반", "상세", "힌트 표시", "미리보기"],
    };

    function Settings() {
      const [language, select] = React.useState("en");
      const [tab, choose] = React.useState(0);
      const [enabled, toggle] = React.useState(false);
      const labels = copy[language];
      return h("section", { "aria-label": "DSLYX baseline" },
        h("h2", null, "DSLYX baseline"),
        h("select", {
          "aria-label": "Language", value: language,
          onChange: event => select(event.target.value),
        }, h("option", { value: "en" }, "English"), h("option", { value: "ko" }, "한국어")),
        h("div", null, labels.slice(0, 2).map((text, index) =>
          h("button", { key: index, "aria-pressed": tab === index, onClick: () => choose(index) }, text))),
        tab === 0
          ? h("label", null, h("input", {
              type: "checkbox", checked: enabled, onChange: event => toggle(event.target.checked),
            }), labels[2])
          : h("output", null, labels[3] + (enabled ? " ✓" : " —")));
    }

    return {
      name: "dslyx-settings",
      inject: ["slots", "locale", "configForms"],
      apply(ctx) {
        // @baseline-probe
        ctx.slots.inject("settings.section", () => ctx.slots.register({
          name: "settings.section", id: "dslyx-settings", order: 90, label: () => "DSLYX",
        }, Settings));
      },
    };
  },
});
