import { choiceToken } from "./conflicts.mjs";

const copy = {
  restore: ["Restore", "복원"],
  lastSave: [
    "Last save · review before applying",
    "마지막 저장 · 복원할 내용을 확인한 뒤 적용하세요",
  ],
  changed: [
    "Changed again. Review current settings.",
    "다시 변경됐습니다. 최신 설정을 검토하세요.",
  ],
  independent: ["Merge candidate", "병합 후보"],
  field: ["Both edited", "양쪽 수정"],
  inheritance: ["Inheritance changed", "상속 변경"],
  missing: ["Row unavailable", "행 사용 불가"],
  order: ["Row order", "행 순서"],
  remove: ["Remove row", "행 삭제"],
  insert: ["Insert row", "행 추가"],
  initial: ["Original", "기준"],
  draft: ["Draft", "초안"],
  latest: ["Latest", "최신"],
  explicit: ["Explicit", "직접 지정"],
  inherited: ["Inherited", "상속"],
  keep: ["Keep draft", "초안 유지"],
  discard: ["Use latest", "최신 사용"],
  required: ["Choose one", "선택 필요"],
  resolved: ["No remaining row changes", "남은 행 변경 없음"],
  confirm: ["Confirm selection", "선택 확인"],
};
export function reviewText(store, key) {
  const name = "review." + key;
  const text = store.t(name);
  return text === name ? copy[key][store.getSnapshot().locale === "ko" ? 1 : 0] : text;
}

export function useReview(React, state, enabled) {
  const prefix = React.useId();
  const [selection, setSelection] = React.useState(() => new Map());
  const items = enabled && state.review;
  if (!items) return;
  const action = (item) =>
    item.parent && selection.get(choiceToken(item.parent)) === "discard"
      ? "discard"
      : selection.get(choiceToken(item)) ?? (item.required ? undefined : "keep");
  function choose(item, value) {
    const next = new Map();
    for (const current of items) {
      const token = choiceToken(current);
      if (selection.has(token)) next.set(token, selection.get(token));
    }
    next.set(choiceToken(item), value);
    if (item.kind === "insert") {
      for (const child of items)
        if (child.parent === item) {
          if (value === "discard") next.set(choiceToken(child), "discard");
          else next.delete(choiceToken(child));
        }
    }
    setSelection(next);
  }
  const decisions = items.map((item) => ({ item, action: action(item) }));
  return { prefix, items, decisions, choose, action, complete: decisions.every((d) => d.action) };
}

export function reviewRows(React, plan, store, label, display) {
  const h = React.createElement;
  const t = (key) => reviewText(store, key);
  if (!plan.items.length) return h("p", null, t("resolved"));
  return plan.items.map((item, index) => {
    const { id, row, kind } = item;
    const structural = kind === "remove" || kind === "insert";
    const title = label(id) + (structural ? " · " + row : "");
    const parent = item.parent;
    const blocked = parent && plan.action(parent) === "discard";
    return h(
      "fieldset",
      {
        key: index,
        "data-review-kind": kind,
        style: {
          border: 0,
          borderBlockEnd: "1px solid var(--rule, currentColor)",
          minWidth: 0,
          padding: "6px 0 12px",
          margin: "14px 0",
          overflowWrap: "anywhere",
        },
      },
      h(
        "legend",
        null,
        h("strong", null, title),
        " · ",
        t(kind),
        item.required ? " · " + t("required") : "",
      ),
      h(
        "div",
        {
          style: {
            display: "grid",
            gridTemplateColumns:
              "var(--dslyx-review-columns,repeat(auto-fit,minmax(min(100%,9em),1fr)))",
            gap: 8,
          },
        },
        ["initial", "draft", "latest"].map((key) => {
          const part = item[key];
          const value =
            part?.value == null ? "—" : structural ? part.value : display(id, part.value);
          return h(
            "div",
            { key, className: "dslyx-comparison" },
            h(
              "small",
              null,
              t(key),
              part && !structural ? " · " + t(part.explicit ? "explicit" : "inherited") : "",
            ),
            h(
              "div",
              { style: { whiteSpace: "pre-wrap", fontWeight: key === "draft" ? 650 : 450 } },
              value,
            ),
          );
        }),
      ),
      h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 6 } },
        ["keep", "discard"].map((option) =>
          h(
            "label",
            { key: option, style: { display: "inline-flex", alignItems: "center", gap: 6 } },
            h("input", {
              type: "radio",
              name: plan.prefix + "-" + index,
              "aria-label": t(option) + " · " + title,
              style: { width: "1em", height: "1em", margin: 0 },
              checked: plan.action(item) === option,
              disabled: blocked || (!item.canKeep && option === "keep"),
              onChange: () => plan.choose(item, option),
            }),
            t(option),
          ),
        ),
      ),
    );
  });
}
