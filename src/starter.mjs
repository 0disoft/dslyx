import { validateGroups } from "./rows.mjs";
import { expandRows, rowTools } from "./row-ui.mjs";
import { withPanelStyles } from "./panel-styles.mjs";
import { definePages } from "./pages.mjs";
import { bindings } from "./bindings.mjs";
import { createEditor, hostForm } from "./settings.mjs";
import { createI18n } from "./i18n.mjs";
import { createFormUI, createLanguageUI, createSettingsUI } from "./react.mjs";
import { registerSurfaces } from "./host.mjs";

export function language(ctx, React, id, messages = {}) {
  const store = createI18n({ pluginId: id, host: ctx.locale, messages });
  ctx.effect(() => store.dispose);
  return { store, ...createLanguageUI(React) };
}

export function settings(ctx, React, id, { categories, messages, renderItem }) {
  const { store } = language(ctx, React, id, messages);
  createSettingsUI(React).registerPages(ctx, {
    pages: [{ id, label: id, categories }],
    store,
    options: () => ({ renderItem }),
  });
}

export const starterStyles = /* @__PURE__ */ withPanelStyles(`
.dslyx-starter>.dslyx-title{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:1px solid var(--rule);margin-bottom:18px}
.dslyx-starter textarea[hidden]{display:none}
.dslyx-tools,.dslyx-caption{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;margin-block:12px}
.dslyx-tools strong,.dslyx-caption span:first-child{margin-inline-end:auto}
.dslyx-tools button{font:inherit;font-size:.9em;border:0;background:transparent;color:inherit;cursor:pointer;padding:7px 12px;border-radius:6px}
.dslyx-tools button:hover{background:var(--wash)}
.dslyx-tools button[aria-pressed=true]{background:var(--dslyx-active);color:var(--dslyx-accent);font-weight:650}
.dslyx-caption{font-size:.85em;font-variant-numeric:tabular-nums;opacity:.85}
.dslyx-reading{min-height:12em;padding:18px 0;white-space:pre-wrap;line-height:1.85;border-block:1px solid var(--rule);max-width:70ch;margin-inline:auto}
.dslyx-starter textarea{display:block;width:100%;min-height:12em;resize:vertical;line-height:1.65;padding:16px}
.dslyx-list{display:grid;grid-template-columns:minmax(0,36%) minmax(0,1fr);gap:14px 22px}
.dslyx-list .dslyx-tools{grid-column:1/-1;margin:0;flex-wrap:nowrap}
.dslyx-list input{flex:1}
.dslyx-tools output{font-variant-numeric:tabular-nums;white-space:nowrap;font-size:.9em}
.dslyx-list li{list-style:none}
.dslyx-list ul{margin:0;padding:0;list-style:none;max-height:20em;overflow:auto}
.dslyx-list button{width:100%;color:inherit;font:inherit;cursor:pointer;padding:10px 12px;background:none;border:0;border-radius:6px;text-align:start;overflow-wrap:anywhere}
.dslyx-list button:focus-visible{outline-offset:-2px}
.dslyx-list button:hover{background:var(--wash)}
.dslyx-list button[aria-pressed=true]{background:var(--dslyx-active);color:var(--dslyx-accent);font-weight:650}
.dslyx-list article{border-inline-start:1px solid var(--rule);padding:6px 0 6px 22px;line-height:1.65}
.dslyx-list article h3{margin:0 0 8px;font-size:1.12em}
.dslyx-list article p{margin:0;line-height:1.6}
@container(max-width:440px){
.dslyx-list{grid-template-columns:minmax(0,1fr)}
.dslyx-list ul{max-height:10em}
.dslyx-list article{border:none;border-top:1px solid var(--rule);padding:14px 0}
}
`);

export function custom(ctx, React, id, Body, messages) {
  const { store, LanguagePicker, useLanguage } = language(ctx, React, id, messages);
  const h = React.createElement;
  function Panel() {
    const { locale } = useLanguage(store);
    return h(
      "section",
      { lang: locale, className: "dslyx-starter" },
      h("style", null, starterStyles),
      h("div", { className: "dslyx-title" }, h("h2", null, id), h(LanguagePicker, { store })),
      h(Body, { store }),
    );
  }
  registerSurfaces(ctx, { id, settings: Panel });
}

export function listBody(React, rows) {
  const h = React.createElement;
  const ListRow = React.memo(function ListRow({ row, title, active, select }) {
    return h(
      "li",
      null,
      h(
        "button",
        {
          type: "button",
          "aria-pressed": active,
          tabIndex: active ? 0 : -1,
          onClick: () => select(row),
        },
        title,
      ),
    );
  });

  function List({ store }) {
    const [choice, select] = React.useState(rows[0]);
    const [query, search] = React.useState("");
    const items = React.useRef(null);
    const term = query.trim().toLowerCase();
    const filtered = React.useMemo(
      () => (term ? rows.filter((row) => row.title.toLowerCase().includes(term)) : rows),
      [term],
    );
    const selected = filtered.includes(choice) ? choice : filtered[0];
    const index = filtered.indexOf(selected);
    function navigate(event) {
      if (
        event.nativeEvent.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !filtered.length
      )
        return;
      const search = event.target.type === "search";
      const key = event.key;
      if (search && !["ArrowDown", "ArrowUp"].includes(key)) return;
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
      event.preventDefault();
      const next =
        key === "Home"
          ? 0
          : key === "End"
            ? filtered.length - 1
            : search
              ? key === "ArrowDown"
                ? 0
                : filtered.length - 1
              : (index + (key === "ArrowDown" ? 1 : -1) + filtered.length) % filtered.length;
      select(filtered[next]);
      items.current.children[next].querySelector("button").focus();
    }
    return h(
      "div",
      { className: "dslyx-list", onKeyDown: navigate },
      h(
        "div",
        { className: "dslyx-tools" },
        h("input", {
          type: "search",
          placeholder: store.t("common.search"),
          "aria-label": store.t("common.search"),
          value: query,
          onChange: (e) => search(e.target.value),
        }),
        h(
          "output",
          { "aria-label": store.t("common.search") },
          index + 1 + " / " + filtered.length,
        ),
      ),
      h(
        "ul",
        { ref: items },
        filtered.map((row) =>
          h(ListRow, { key: row.id, row, title: row.title, active: selected === row, select }),
        ),
      ),
      !filtered.length && h("p", { role: "status" }, store.t("common.search") + " · 0"),
      selected &&
        h(
          "article",
          { "aria-live": "polite" },
          h("h3", null, selected.title),
          h("p", null, selected.detail),
        ),
    );
  }
  return List;
}

export function list(ctx, React, id, rows) {
  custom(ctx, React, id, listBody(React, rows));
}

export function validateCategories(categories) {
  const fixed = categories.filter((c) => !c.repeat).flatMap((c) => c.items);
  const { resolve } = bindings(fixed);
  validateGroups(
    fixed,
    categories.filter((c) => c.repeat),
  );
  function link(entry, lookup = resolve) {
    if (entry.when === undefined) return entry;
    let toggle;
    try {
      toggle = lookup(entry.when);
    } catch (error) {
      throw Error("Expected a toggle ID for " + entry.id + ".when", { cause: error });
    }
    if (toggle.type !== "toggle") throw Error("Expected a toggle ID for " + entry.id + ".when");
    return { ...entry, when: toggle.id };
  }
  const linked = categories.map((c) => {
    const lookup = c.repeat ? bindings(c.items).resolve : resolve;
    return { ...link(c), items: c.items.map((item) => link(item, lookup)) };
  });
  definePages([{ id: "settings", label: "Settings", categories: linked }]);
  return linked;
}

export function persistent(
  ctx,
  React,
  id,
  categories,
  messages,
  render,
  namespace = id,
  { conflictReview = true } = {},
) {
  categories = validateCategories(categories);
  const { store } = language(ctx, React, id, messages);
  const editor = createEditor({
    form: hostForm(namespace, ctx.configForms.get(namespace)),
    fields: categories.filter((c) => !c.repeat).flatMap((c) => c.items),
    groups: categories.filter((c) => c.repeat),
  });
  ctx.effect(() => () => editor.dispose());
  const { Field, Review, useEditor } = createFormUI(React);
  const controls = {
    renderItem: ({ item, controlId, category }) =>
      item.toolbar
        ? rowTools(React, editor, store, { item, controlId, category })
        : (render?.({ item, target: editor.target(item.id), editor, store, controlId, Field }) ??
          React.createElement(Field, { editor, store, target: editor.target(item.id), controlId })),
    actions: ({ locate }) => React.createElement(Review, { editor, store, locate, conflictReview }),
  };
  function useConditionalOptions() {
    const flags = useEditor(editor).values;
    return { ...controls, flags };
  }
  const conditional = categories.some(
    (c) => c.repeat || c.when || c.items.some((item) => item.when),
  );
  createSettingsUI(React).registerPages(ctx, {
    pages: [{ id, label: id, categories }],
    store,
    options: conditional ? useConditionalOptions : () => controls,
    expand: categories.some((c) => c.repeat)
      ? (category) => expandRows(category, editor, store)
      : undefined,
  });
}
