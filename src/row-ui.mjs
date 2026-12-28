import { cellId } from "./rows.mjs";

const copy = {
  add: ["Add row", "행 추가"],
  up: ["Move up", "위로"],
  down: ["Move down", "아래로"],
  remove: ["Remove", "삭제"],
  inherited: ["Inherited", "상속됨"],
  invalid: [
    "Row order does not match the stored keys. Editing is disabled.",
    "행 순서와 저장된 키가 달라 편집을 중지했습니다.",
  ],
  conflict: [
    "Row membership or order needs review. Cancel the draft and reload before changing rows.",
    "행 구성 또는 순서를 다시 확인하세요. 초안을 취소하고 새로고침한 뒤 변경하세요.",
  ],
};
export function rowMessage(store, name) {
  const key = "rows." + name,
    translated = store.t(key);
  return translated !== key ? translated : copy[name][store.getSnapshot().locale === "ko" ? 1 : 0];
}
export const shortKey = (key) => (/^r-[a-f0-9-]{36}$/.test(key) ? key.slice(2, 10) : key);

export function expandRows(category, editor, store) {
  if (!category.repeat) return category;
  const items = [];
  const rows = editor.rows(category.id);
  rows.forEach(({ key, removable }, position) => {
    items.push({
      id: "@row:" + category.id + ":" + key,
      label: key,
      display: shortKey(key),
      toolbar: { key, removable, position, rows },
    });
    for (const item of category.items) {
      const id = cellId(item.id, key);
      items.push({
        ...editor.fields.get(id),
        when: item.when ? cellId(item.when, key) : undefined,
        display: store.t(item.label) + " · " + shortKey(key),
      });
    }
  });
  const add = rowMessage(store, "add");
  items.push({
    id: "@add:" + category.id,
    label: add,
    display: store.t(category.label),
    toolbar: { rows },
  });
  return { ...category, items };
}

export function rowTools(React, editor, store, { item, category, controlId }) {
  const { key, position, rows, removable } = item.toolbar;
  const h = React.createElement;
  const state = editor.getSnapshot();
  const locked = !state.writable || state.pending || state.conflict;
  const group = category.id;
  function after(event, action) {
    const panel = event.currentTarget.closest(".dslyx-page");
    const focusKey = action();
    requestAnimationFrame(() => {
      const next = [...panel.querySelectorAll("[data-row-key]")].find(
        (el) => el.dataset.rowKey === focusKey && el.dataset.rowGroup === group,
      );
      const control = next
        ?.closest(".dslyx-row")
        ?.nextElementSibling?.querySelector("input,select,textarea,button");
      const add = [...panel.querySelectorAll("[data-add-group]")].find(
        (el) => el.dataset.addGroup === group,
      );
      (control ?? add)?.focus();
    });
  }
  function button(action, click, disabled = false, first = false) {
    const label = rowMessage(store, action);
    return h(
      "button",
      {
        type: "button",
        id: first ? controlId : undefined,
        disabled: locked || disabled,
        "aria-label": key ? label + " · " + shortKey(key) : label,
        "data-add-group": key ? undefined : group,
        onClick: (event) => after(event, click),
        style: {
          border: 0,
          borderRadius: 6,
          padding: "6px 10px",
          font: "inherit",
          background: "var(--wash)",
          color: "inherit",
          cursor: locked || disabled ? "default" : "pointer",
          opacity: locked || disabled ? 0.48 : 1,
        },
      },
      label,
    );
  }
  if (!key) return button("add", () => editor.addRow(group), false, true);
  return h(
    "div",
    {
      className: "dslyx-field",
      role: "group",
      "aria-label": key,
      "data-row-key": key,
      "data-row-group": group,
    },
    button(
      "up",
      () => {
        editor.moveRow(group, key, rows[position - 1].key);
        return key;
      },
      position === 0,
      true,
    ),
    button(
      "down",
      () => {
        editor.moveRow(group, key, rows[position + 2]?.key);
        return key;
      },
      position === rows.length - 1,
    ),
    removable
      ? button("remove", () => {
          editor.removeRow(group, key);
          return rows[position + 1]?.key ?? rows[position - 1]?.key;
        })
      : h("small", null, rowMessage(store, "inherited")),
  );
}
