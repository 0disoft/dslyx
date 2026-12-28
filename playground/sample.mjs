import { createI18n } from "../src/i18n.mjs";
import { callbackForm, createEditor } from "../src/settings.mjs";
import { createFormUI } from "../src/form-ui.mjs";

const copy = {
  ko: [
    "요금 비교",
    "공급자",
    "현재 요금",
    "다음 전환",
    "오늘 피크",
    "호출 보호",
    "일반",
    "피크",
    "등록된 항목이 없습니다.",
    "자동 지침",
    "적용 현황",
    "검증 완료",
    "선택한 모델",
    "현재 지침",
    "저장 오류 · 다시 시도하세요.",
    "다른 설정이 저장됐습니다. 변경 내용을 확인하세요.",
    "초안 유지",
    "적용 중…",
    "읽기 전용",
    "저장됨",
  ],
  en: [
    "Rate comparison",
    "Provider",
    "Current rate",
    "Next change",
    "Peak hours",
    "Usage protection",
    "Standard",
    "Peak",
    "No entries.",
    "Automatic guidance",
    "Status",
    "Verified",
    "Selected model",
    "Current instruction",
    "Save failed. Try again.",
    "Settings changed. Review the draft.",
    "Keep draft",
    "Saving…",
    "Read only",
    "Saved",
  ],
  zh: [
    "费率比较",
    "供应商",
    "当前费率",
    "下次切换",
    "今日高峰",
    "调用保护",
    "普通",
    "高峰",
    "暂无数据",
    "自动指令",
    "应用状态",
    "已验证",
    "所选模型",
    "当前指令",
  ],
  ja: [
    "料金比較",
    "プロバイダー",
    "現在の料金",
    "次の切り替え",
    "ピーク時間",
    "呼び出し保護",
    "通常",
    "ピーク",
    "データなし",
    "自動指示",
    "適用状況",
    "検証済み",
    "選択モデル",
    "現在の指示",
  ],
  es: [
    "Comparar tarifas",
    "Proveedor",
    "Tarifa actual",
    "Próximo cambio",
    "Horas punta",
    "Protección de uso",
    "Normal",
    "Punta",
    "Sin datos",
    "Instrucciones automáticas",
    "Estado",
    "Verificado",
    "Modelo seleccionado",
    "Instrucción actual",
  ],
  fr: [
    "Comparatif des tarifs",
    "Fournisseur",
    "Tarif actuel",
    "Prochaine transition",
    "Heures pleines",
    "Protection des appels",
    "Normal",
    "Pointe",
    "Aucune donnée",
    "Consignes automatiques",
    "État",
    "Vérifié",
    "Modèle choisi",
    "Consigne actuelle",
  ],
  de: [
    "Tarifvergleich",
    "Anbieter",
    "Aktueller Tarif",
    "Nächster Wechsel",
    "Spitzenzeiten",
    "Anrufschutz",
    "Standard",
    "Spitze",
    "Keine Einträge",
    "Automatische Anweisungen",
    "Status",
    "Geprüft",
    "Ausgewähltes Modell",
    "Aktuelle Anweisung",
  ],
  ru: [
    "Сравнение тарифов",
    "Поставщик",
    "Текущий тариф",
    "Смена тарифа",
    "Часы пик",
    "Защита вызовов",
    "Обычный",
    "Пик",
    "Нет данных",
    "Автоинструкции",
    "Состояние",
    "Проверено",
    "Модель",
    "Инструкция",
  ],
  pt: [
    "Comparar tarifas",
    "Provedor",
    "Tarifa atual",
    "Próxima mudança",
    "Horário de pico",
    "Proteção de uso",
    "Normal",
    "Pico",
    "Sem dados",
    "Instruções automáticas",
    "Estado",
    "Verificado",
    "Modelo",
    "Instrução atual",
  ],
  hi: [
    "दर तुलना",
    "प्रदाता",
    "वर्तमान दर",
    "अगला बदलाव",
    "व्यस्त समय",
    "कॉल सुरक्षा",
    "सामान्य",
    "व्यस्त",
    "कोई डेटा नहीं",
    "स्वचालित निर्देश",
    "स्थिति",
    "सत्यापित",
    "चयनित मॉडल",
    "वर्तमान निर्देश",
  ],
};
const rates = [
  ["DeepSeek", "D", 10, 13, 1],
  ["Alibaba Cloud", "A", 11, 14, 1],
  ["Command Code", "C", 8, 11, 2],
  ["Northstar AI", "N", 13, 16, 1],
  ["Orchid Studio", "O", 9, 12, 1.5],
  ["Atlas Cloud", "A", 14, 17, 1],
  ["Summit Compute", "S", 7, 10, 2],
  ["Mosaic Labs", "M", 12, 15, 1],
  ["Lighthouse Research Cloud", "L", 10, 12, 1],
  ["Cedar Inference", "C", 6, 10, 2],
  ["Meridian", "M", 15, 19, 1],
  ["Cloudline", "C", 9, 11, 1.5],
];

export function makeModel(scenario) {
  const initial = {
    status: "ready",
    revision: 1,
    base: { enabled: true },
    value: { enabled: true },
    user: {},
    writable: scenario !== "readonly",
  };
  let attempt = 0;
  const form = callbackForm(initial, async ([op], revision) => {
    attempt++;
    if (scenario === "slow") await new Promise((resolve) => setTimeout(resolve, 1500));
    if (attempt === 1 && scenario === "error") throw Error("simulated");
    const next = { ...initial, revision: revision + 1 };
    if (attempt === 1 && scenario === "conflict") return { ok: false, snapshot: next };
    const user = op.op === "unset" ? {} : { enabled: op.value };
    return { ok: true, snapshot: { ...next, user, value: { ...next.base, ...user } } };
  });
  return createEditor({ form, fields: [{ id: "enabled", type: "toggle", label: "feature" }] });
}

export function createSample(React) {
  const h = React.createElement;
  const { Review, useEditor } = createFormUI(React);
  return function Sample({ example, locale, theme, scenario, source, Custom }) {
    const peak = example === "peak";
    const words = copy[locale] ?? copy.en;
    const editor = React.useMemo(() => makeModel(scenario), [scenario, example]);
    React.useEffect(() => () => editor.dispose(), [editor]);
    const state = useEditor(editor);
    const toggle = React.useRef(null);
    const editing = state.changes.length > 0;
    const wasEditing = React.useRef(false);
    React.useLayoutEffect(() => {
      const button = toggle.current;
      if (wasEditing.current && !editing && button) {
        const doc = button.ownerDocument;
        if (doc.hasFocus() && doc.activeElement === doc.body) button.focus();
      }
      wasEditing.current = editing;
    }, [editing]);
    const store = React.useMemo(() => {
      const messages = {};
      for (const [id, w] of Object.entries(copy)) {
        messages[id] = Object.fromEntries(
          [
            "feature",
            "form.failed",
            "form.conflict",
            "form.rebase",
            "form.pending",
            "form.readonly",
            "common.saved",
          ].map((k, i) => [k, w[i ? 13 + i : peak ? 5 : 9]]),
        );
      }
      const result = createI18n({ pluginId: "preview", storage: null, messages });
      result.setLanguage(locale);
      return result;
    }, [locale, peak]);
    if (Custom) return h(Custom, { locale, theme, scenario, source, editor, state, store });
    const time = (n) => String(n).padStart(2, "0") + ":00";
    const enabled = state.values.enabled;
    const empty = scenario === "empty";
    return h(
      "section",
      { className: "sample", lang: locale, "data-theme": theme },
      h(
        "div",
        { className: "sample-head" },
        h("h1", null, peak ? "Peak Guard" : "Breeder"),
        h("span", null, source === "host" ? "DSH · TEST DATA" : "MOCK · UTC+9"),
      ),
      h(
        "div",
        { className: "switch-line" },
        h("strong", null, store.t("feature")),
        h(
          "button",
          {
            type: "button",
            ref: toggle,
            role: "switch",
            "aria-label": store.t("feature"),
            "aria-checked": enabled,
            disabled: !state.writable || state.pending,
            onClick: () => editor.set("enabled", !enabled),
          },
          h("span"),
        ),
      ),
      h(
        "div",
        { className: "dslyx-actions" },
        h(Review, { editor, store }),
        !state.changes.length &&
          state.overrides.includes("enabled") &&
          h("span", { role: "status" }, store.t("common.saved")),
      ),
      h(
        "div",
        { className: "subhead" },
        h("h2", null, peak ? words[0] : words[10]),
        h("small", null, peak ? (empty ? 0 : rates.length) : "v3.43.0"),
      ),
      empty
        ? h("p", { className: "empty" }, words[8])
        : peak
          ? h(
              "div",
              { className: "rates" },
              h(
                "table",
                null,
                h(
                  "thead",
                  null,
                  h(
                    "tr",
                    null,
                    words.slice(1, 5).map((label) => h("th", { key: label }, label)),
                  ),
                ),
                h(
                  "tbody",
                  null,
                  rates.map(([name, , start, end, mult]) =>
                    h(
                      "tr",
                      { key: name },
                      h("td", null, h("div", { className: "provider" }, name)),
                      h(
                        "td",
                        null,
                        h(
                          "span",
                          { className: mult > 1 ? "high" : "low" },
                          words[mult > 1 ? 7 : 6] + " · " + mult + "×",
                        ),
                      ),
                      h("td", { "data-label": words[3] }, time(mult > 1 ? end : start)),
                      h(
                        "td",
                        { "data-label": words[4] },
                        h(
                          "div",
                          { className: "timeline", "aria-hidden": true },
                          h("i", {
                            style: {
                              left: (start / 24) * 100 + "%",
                              width: ((end - start) / 24) * 100 + "%",
                            },
                          }),
                          h("i", { style: { left: ((start + 6) / 24) * 100 + "%", width: "12.5%" } }),
                        ),
                        h(
                          "div",
                          { className: "intervals" },
                          h("span", null, time(start) + "–" + time(end)),
                          h("span", null, time(start + 6) + "–" + time(start + 9)),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : h(
              "dl",
              null,
              [
                [words[11], "4 / 5"],
                [words[12], "deepseek-v4.1-flash · demo"],
                [words[13], "Preserve existing behavior. Keep the change small and verify it."],
              ].map(([label, value]) =>
                h("div", { key: label }, h("dt", null, label), h("dd", null, value)),
              ),
            ),
    );
  };
}
