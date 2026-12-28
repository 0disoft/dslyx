import { createI18n } from "dslyx/i18n";
import { createSettingsUI } from "dslyx/react";
import pages from "./dslyx.pages.json";

const messages = {
  en: {
    rules: "Rules",
    missingTitle: "Incomplete query results",
    missingHint: "Check for missing rows.",
    atomicTitle: "Database transactions",
    staleTitle: "Delayed worker responses",
    unicode: "Unicode boundaries",
    local: "Local storage failures",
    summary: "Show run summary",
    review: "Review",
    duration: "Last run",
  },
  ko: {
    rules: "검사 규칙",
    missingTitle: "불완전한 조회 결과",
    missingHint: "누락된 행을 검사합니다.",
    atomicTitle: "데이터베이스 트랜잭션",
    staleTitle: "워커의 지연 응답",
    unicode: "유니코드 문자열 경계",
    local: "로컬 저장 실패",
    summary: "실행 요약 표시",
    review: "검토",
    duration: "마지막 실행",
  },
};

window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { registerPages } = createSettingsUI(React);
    return {
      name: PLUGIN_ID,
      inject: ["slots", "locale"],
      apply(ctx) {
        const store = createI18n({ pluginId: PLUGIN_ID, host: ctx.locale, messages });
        // External language changes let the test keep focus inside the panel.
        ctx.effect(() => {
          const change = (e) => store.setLanguage(e.detail);
          window.addEventListener("fixture-language", change);
          return () => {
            window.removeEventListener("fixture-language", change);
            store.dispose();
          };
        });
        registerPages(ctx, {
          pages,
          store,
          version: "v0.1.0",
          options: (page) => ({
            renderItem: ({ controlId }) =>
              page.id === "dslyx-review"
                ? h("output", { id: controlId }, "2m 14s")
                : h("input", { id: controlId, type: "checkbox", defaultChecked: true }),
            actions:
              page.id === "dslyx-rules"
                ? ({ store }) =>
                    h(
                      "button",
                      {
                        type: "button",
                        onClick: (event) => {
                          const root = event.currentTarget.closest("section");
                          for (const input of root.querySelectorAll("input[type=checkbox]"))
                            input.checked = true;
                        },
                      },
                      store.t("common.reset"),
                    )
                : undefined,
          }),
        });
      },
    };
  },
});
