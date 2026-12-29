import { monitorForm, subscribeDiagnostics } from "./diagnostics.mjs";
import { put } from "../src/bindings.mjs";
import { createPeak } from "./peak.mjs";
import { createI18n } from "../src/i18n.mjs";
import { createFlatEditor as createEditor } from "../src/settings.mjs";
import { createFormUI } from "../src/form-ui.mjs";
import { sampleCopy } from "./sample-copy.mjs";

export function scenarioForm(scenario, base) {
  const initial = {
    status: "ready",
    revision: 1,
    base,
    value: { ...base },
    user: {},
    writable: scenario !== "readonly",
  };
  let attempt = 0;
  let current = initial;
  const listeners = new Set();
  function publish(next) {
    current = next;
    for (const listener of listeners) listener();
  }
  async function mutate(operations, revision) {
    if (!current.writable || revision !== current.revision) return false;
    attempt++;
    if (scenario === "slow") await new Promise((resolve) => setTimeout(resolve, 1500));
    if (revision !== current.revision || (attempt === 1 && scenario === "error")) return false;
    const next = { ...current, revision: revision + 1 };
    if (attempt === 1 && scenario === "conflict") {
      publish(next);
      return false;
    }
    next.user = structuredClone(next.user);
    next.value = structuredClone(base);
    for (const op of operations) put(next.user, op.path, op.value, op.op === "unset");
    function overlay(target, user) {
      for (const [key, value] of Object.entries(user)) {
        if (value && typeof value === "object" && !Array.isArray(value))
          overlay((target[key] ??= {}), value);
        else target[key] = value;
      }
    }
    overlay(next.value, next.user);
    publish(next);
    return true;
  }
  return {
    getSnapshot: () => current,
    mutate,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

function sampleSession(scenario) {
  const monitor = monitorForm(scenarioForm(scenario, { enabled: true }));
  const editor = createEditor({
    form: monitor.form,
    fields: [{ id: "enabled", type: "toggle", label: "feature" }],
  });
  return { monitor, editor };
}

export function makeModel(scenario) {
  return sampleSession(scenario).editor;
}

export function createSample(React) {
  const h = React.createElement;
  const Peak = createPeak(React);
  function Breeder({ words }) {
    const text = React.useRef(null);
    return h(
      "dl",
      { className: "breeder" },
      h(
        "div",
        { className: "instruction" },
        h(
          "dt",
          null,
          h("span", null, words.instruction),
          h(
            "button",
            {
              type: "button",
              onClick: () =>
                text.current.ownerDocument.getSelection()?.selectAllChildren(text.current),
            },
            words.selectText,
          ),
        ),
        h(
          "dd",
          { ref: text, lang: "en" },
          "Preserve existing behavior. Keep the change small and verify it.",
        ),
      ),
      h("div", null, h("dt", null, words.model), h("dd", null, "deepseek-v4.1-flash · demo")),
      h(
        "div",
        null,
        h("dt", null, words.verified),
        h("dd", null, h("progress", { value: 4, max: 5, "aria-label": words.verified }), "4 / 5"),
      ),
    );
  }
  const { Review, useEditor } = createFormUI(React);
  return function Sample({ example, locale, theme, scenario, source, Custom, diagnostic }) {
    const peak = example === "peak";
    const words = sampleCopy[locale] ?? sampleCopy.en;
    const { monitor, editor } = React.useMemo(() => sampleSession(scenario), [scenario, example]);
    React.useLayoutEffect(
      () => subscribeDiagnostics(monitor, editor, diagnostic),
      [monitor, editor, diagnostic],
    );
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
      for (const [id, labels] of Object.entries(sampleCopy)) {
        messages[id] = {
          ...labels.messages,
          feature: peak ? labels.protection : labels.guidance,
        };
      }
      const result = createI18n({ pluginId: "preview", storage: null, messages });
      result.setLanguage(locale);
      return result;
    }, [locale, peak]);
    if (Custom) return h(Custom, { locale, theme, scenario, source, editor, state, store });
    const enabled = state.values.enabled;
    const empty = scenario === "empty";
    return h(
      "section",
      { className: "sample", lang: locale, "data-theme": theme },
      h(
        "div",
        { className: "sample-top" },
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
      ),
      h(
        "div",
        { className: "dslyx-actions" },
        h(Review, { editor, store }),
        !state.changes.length &&
          state.overrides.includes("enabled") &&
          h("span", { role: "status" }, store.t("common.saved")),
      ),
      (!peak || empty) &&
        h(
          "div",
          { className: "subhead" },
          h("h2", null, peak ? words.comparison : words.status),
          h("small", null, peak ? 0 : "v3.43.0"),
        ),
      empty
        ? h("p", { className: "empty" }, words.empty)
        : peak
          ? h(Peak, { words, key: scenario })
          : h(Breeder, { words }),
    );
  };
}
