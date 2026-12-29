import { optionStyle, disabledOptionStyle } from "./panel-styles.mjs";
import { useReview, reviewRows, reviewText } from "./review-ui.mjs";
import { rowMessage, shortKey } from "./row-ui.mjs";
// Product messages can override form.* in the same store as common.*.
const copy = {
  boolean: "Choose on or off.",
  choice: "Choose a listed option.",
  number: "Enter a number.",
  integer: "Enter a whole number.",
  range: "Check the allowed range.",
  text: "Enter text.",
  length: "Text is too long.",
  unknown: "Save not confirmed. Refresh the current values and review your draft before retrying.",
  failed: "Save failed. Your draft is still here.",
  refused: "Save refused. Your draft is preserved. Check the current settings before retrying.",
  conflict: "Settings changed elsewhere. Review the latest values.",
  inherit: "Use inherited value",
  rebase: "Keep draft on current version",
  readonly: "Read only",
  unavailable: "Settings unavailable",
  pending: "Saving…",
};
function message(store, code) {
  const key = "form." + code;
  const result = store.t(key);
  if (result !== key) return result;
  if (store.getSnapshot?.().locale === "ko") {
    if (code === "refused")
      return "저장이 거절됐습니다. 초안은 유지됩니다. 최신 설정을 확인한 뒤 다시 시도하세요.";
    if (code === "unknown")
      return "저장 결과를 확인하지 못했습니다. 최신 설정을 다시 읽고 초안을 검토하세요.";
    if (code === "conflict") return "다른 곳에서 설정을 변경했습니다. 최신값과 초안을 비교하세요.";
    if (code === "rebase") return "최신 설정에 초안 유지";
  }
  return Object.hasOwn(copy, code) ? copy[code] : code;
}

export function createFormUI(React) {
  const h = React.createElement;
  function useEditor(editor) {
    return React.useSyncExternalStore(editor.subscribe, editor.getSnapshot, editor.getSnapshot);
  }
  const overrideSets = new WeakMap();
  function fieldSnapshot(editor, id, custom) {
    let previous;
    return () => {
      const state = editor.getSnapshot();
      let overrides = overrideSets.get(state);
      if (!overrides) {
        overrides = new Set(state.overrides);
        overrideSets.set(state, overrides);
      }
      const overridden = overrides.has(id);
      const value = state.values[id];
      const invalid = state.errors[id];
      const issue = invalid || (state.failure?.id === id && !state.conflict && state.failure.code);
      const pending = overridden && state.pending;
      // Custom renderers may read other fields through the editor.
      const source = custom ? state : undefined;
      if (
        !previous ||
        previous.source !== source ||
        !Object.is(previous.value, value) ||
        previous.invalid !== invalid ||
        previous.issue !== issue ||
        previous.writable !== state.writable ||
        previous.overridden !== overridden ||
        previous.pending !== pending
      )
        previous = { source, value, invalid, issue, writable: state.writable, overridden, pending };
      return previous;
    };
  }
  function Field({ editor, store, id: flatId, target, controlId, render }) {
    const id = editor.locate ? editor.locate(target) : flatId;
    const field = editor.fields.get(id);
    const custom = field.type === "custom";
    const read = React.useMemo(() => fieldSnapshot(editor, id, custom), [editor, id, custom]);
    const state = React.useSyncExternalStore(editor.subscribe, read, read);
    const { value, invalid, issue } = state;
    const props = {
      id: controlId,
      disabled: !state.writable,
      "aria-invalid": !!invalid,
      "aria-describedby": issue ? controlId + "-error" : undefined,
    };
    const set = (next) => editor.set(target ?? id, next);
    const onChange = (e) => set(e.target.value);
    let control;
    switch (field.type) {
      case "toggle":
        control = h("input", {
          ...props,
          type: "checkbox",
          checked: !!value,
          onChange: (e) => set(e.target.checked),
        });
        break;
      case "select": {
        const matches = (candidate) => field.options.some((option) => option.value === candidate);
        const known = matches(value);
        // Keep absent values distinct even if the empty string is a valid choice.
        let selected = typeof value === "string" ? value : "";
        if (!known) while (matches(selected)) selected += "_";
        control = h(
          "select",
          { ...props, "data-dslyx-select": "field", value: selected, onChange },
          !known &&
            h("option", { value: selected, disabled: true, style: disabledOptionStyle },
              String(value ?? "—") || "—"),
          field.options.map((option) =>
            h("option", { key: option.value, value: option.value, style: optionStyle },
              store.t(option.label)),
          ),
        );
        break;
      }
      case "custom":
        control = render({ props, value, set, store });
        break;
      default:
        control = h("input", {
          ...props,
          type: field.type,
          value: value ?? "",
          onChange,
          min: field.min,
          max: field.max,
          step: field.type === "number" ? (field.integer ? 1 : "any") : undefined,
          required: field.required,
        });
    }
    return h(
      "div",
      { className: "dslyx-field" },
      control,
      state.overridden &&
        h(
          "button",
          {
            type: "button",
            disabled: !state.writable || state.pending,
            "aria-label":
              message(store, "inherit") +
              " · " +
              store.t(field.label ?? id) +
              (field.sourceId ? " · " + shortKey(field.binding.row) : ""),
            onClick: () => editor.unset(target ?? id),
          },
          message(store, "inherit"),
        ),
      issue &&
        h(
          "div",
          { role: "alert", id: controlId + "-error" },
          message(store, issue),
          issue === "range" ? " (" + (field.min ?? "−∞") + " – " + (field.max ?? "∞") + ")" : null,
        ),
    );
  }

  function Review({ editor, store, locate, conflictReview = true }) {
    const state = useEditor(editor);
    const { changes, conflict, pending, failure } = state;
    const plan = useReview(React, state, conflictReview);
    const layoutConflict = !plan && conflict && changes.some((c) => editor.fields.get(c.id)?.order);
    const label = (id) => {
      const f = editor.fields.get(id);
      return store.t(f?.label ?? id) + (f?.sourceId ? " · " + shortKey(f.binding.row) : "");
    };
    const display = (id, value) => {
      const field = editor.fields.get(id);
      if (field.order)
        return (
          JSON.parse(value ?? "[]")
            .map(shortKey)
            .join(" › ") || "—"
        );
      if (field.type === "toggle") return store.t(value ? "common.enabled" : "common.disabled");
      if (field.type === "select") {
        const option = field.options.find((o) => o.value === value);
        return option ? store.t(option.label) : String(value ?? "—") || "—";
      }
      return String(value ?? "—");
    };
    const status =
      state.status === "invalid-rows"
        ? rowMessage(store, "invalid")
        : layoutConflict
          ? rowMessage(store, "conflict")
          : state.status === "loading"
            ? store.t("common.loading")
            : state.status !== "ready"
              ? message(store, "unavailable")
              : !state.writable
                ? message(store, "readonly")
                : pending
                  ? message(store, "pending")
                  : conflict
                    ? message(store, state.uncertain ? "unknown" : "conflict")
                    : null;
    if (!changes.length && !status) {
      if (!state.restores?.length) return null;
      return h(
        "div",
        {
          className: "dslyx-restores",
          style: {
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
            overflowWrap: "anywhere",
          },
        },
        h("small", null, reviewText(store, "lastSave")),
        state.restores.map(({ id, changed }) =>
          changed
            ? h(
                "span",
                { key: id, role: "status" },
                label(id) + " · " + reviewText(store, "changed"),
              )
            : h(
                "button",
                { key: id, type: "button", onClick: () => editor.stageRestore(state, id) },
                reviewText(store, "restore") + " · " + label(id),
              ),
        ),
      );
    }
    return h(
      React.Fragment,
      null,
      h(
        "div",
        { style: { flexBasis: "100%", minWidth: 0 } },
        status &&
          h("p", { role: conflict ? "alert" : "status", style: { fontWeight: 600 } }, status),
        failure &&
          !failure.id &&
          !conflict &&
          h("p", { role: "alert" }, message(store, failure.code)),
        plan
          ? reviewRows(React, plan, store, label, display)
          : changes.map(({ id, before, after, inherit }) => {
              const jump = locate?.(id);
              return h(
                "div",
                {
                  key: id,
                  className: "dslyx-change",
                  style: {
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "baseline",
                    gap: "4px 12px",
                    paddingBlock: "7px",
                    overflowWrap: "anywhere",
                  },
                },
                h(
                  "div",
                  { style: { flex: "1 1 9em", minWidth: 0 } },
                  jump
                    ? h("button", { type: "button", onClick: jump }, label(id))
                    : h("strong", null, label(id)),
                ),
                h(
                  "div",
                  {
                    style: {
                      flex: "2 1 14em",
                      display: "grid",
                      gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)",
                      gap: "10px",
                      whiteSpace: "pre-wrap",
                    },
                  },
                  h("span", { style: { opacity: 0.75 } }, display(id, before)),
                  " → ",
                  h(
                    "strong",
                    null,
                    display(id, after),
                    inherit ? " (" + message(store, "inherit") + ")" : null,
                  ),
                ),
                state.errors[id] &&
                  h(
                    "span",
                    { className: "dslyx-issue", style: { flexBasis: "100%" } },
                    message(store, state.errors[id]),
                  ),
                !conflict &&
                  failure?.id === id &&
                  h(
                    "span",
                    { className: "dslyx-issue", style: { flexBasis: "100%" } },
                    message(store, failure.code),
                  ),
              );
            }),
      ),
      changes.length > 0 &&
        h(
          "button",
          { type: "button", disabled: pending, onClick: editor.discard },
          store.t("common.cancel"),
        ),
      layoutConflict
        ? null
        : conflict
          ? h(
              "button",
              {
                type: "button",
                disabled: !state.writable || (plan && !plan.complete),
                onClick: () =>
                  plan
                    ? editor.resolveReview(state, plan.decisions)
                    : editor.locate
                      ? editor.rebase(
                          state,
                          changes.map(({ target }) => ({ target, action: "keep" })),
                        )
                      : editor.rebase(state.currentRevision),
              },
              plan && (!plan.items.length || plan.decisions.some((d) => d.action === "discard"))
                ? reviewText(store, "confirm")
                : message(store, "rebase"),
            )
          : changes.length > 0 &&
            h(
              "button",
              { type: "button", disabled: !state.canSave, onClick: editor.save },
              store.t(failure ? "common.retry" : "common.apply"),
            ),
    );
  }
  return { useEditor, Field, Review };
}
