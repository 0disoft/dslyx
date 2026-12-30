import { canIssueRowKey, cellId } from "./rows.mjs";

const copy = {
  add: ["Add row", "행 추가"],
  keyUnavailable: [
    "To add rows, open this page on localhost or HTTPS in a browser that supports randomUUID.",
    "행을 추가하려면 randomUUID를 지원하는 브라우저에서 localhost 또는 HTTPS로 접속하세요.",
  ],
  up: ["Move up", "위로"],
  down: ["Move down", "아래로"],
  remove: ["Remove", "삭제"],
  inherited: ["Inherited", "상속됨"],
  invalid: [
    "Invalid row order or reused row key. Check the stored rows and order before editing.",
    "행 순서가 잘못됐거나 삭제한 키를 다시 사용했습니다. 저장된 행과 순서를 확인하세요.",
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
  const columns = rows.length
    ? category.items.map(({ id, when, label }) => ({ id, when, prefix: store.t(label) + " · " }))
    : [];
  rows.forEach(({ key, removable }, position) => {
    const display = shortKey(key);
    items.push({
      id: "@row:" + category.id + ":" + key,
      label: key,
      display,
      toolbar: { key, removable, position, rows },
    });
    for (const item of columns) {
      const id = cellId(item.id, key);
      items.push({
        ...editor.fields.get(id),
        when: item.when ? cellId(item.when, key) : undefined,
        display: item.prefix + display,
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
      const first = next?.closest(".dslyx-row")?.nextElementSibling;
      const control = first?.querySelector("[data-row-key]")
        ? null
        : first?.querySelector("input,select,textarea,button");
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
  if (!key) {
    const available = canIssueRowKey();
    return h(
      React.Fragment,
      null,
      button("add", () => editor.addRow(group), !available, true),
      !available && h("small", { role: "status" }, rowMessage(store, "keyUnavailable")),
    );
  }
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
