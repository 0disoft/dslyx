import { validateCategories } from "./categories.mjs";
import { rowProjection } from "./row-projection.mjs";
import { expandRows, rowTools } from "./row-ui.mjs";
import { withPanelStyles } from "./panel-styles.mjs";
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
.dslyx-tools,.dslyx-caption{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;margin-block:12px}
.dslyx-tools strong,.dslyx-caption span:first-child{margin-inline-end:auto}
.dslyx-tools button{font:inherit;font-size:.9em;border:0;background:transparent;color:inherit;cursor:pointer;padding:7px 12px;border-radius:6px}
.dslyx-tools button:hover{background:var(--wash)}
.dslyx-tools button[aria-pressed=true]{background:var(--dslyx-active);color:var(--dslyx-accent);font-weight:650}
.dslyx-draft{max-width:68ch;margin-inline:auto}
.dslyx-draft .dslyx-tools button[aria-pressed=true]{border-radius:0;box-shadow:inset 0 -2px currentColor;background:transparent}
.dslyx-draft .dslyx-tools{gap:4px;margin:0}
.dslyx-draft .dslyx-tools strong{font-size:1.14em}
.dslyx-caption{font-size:.92em;font-variant-numeric:tabular-nums;gap:6px 12px;margin:8px 0 15px;border-top:1px solid var(--rule);padding-top:10px}
.dslyx-caption span:last-child{font-weight:650;color:var(--dslyx-accent)}
.dslyx-reading,.dslyx-starter .dslyx-draft textarea:not([hidden]){display:block;box-sizing:border-box;width:100%;min-height:16em;line-height:1.75;font-size:1.08em;padding:1em;white-space:pre-wrap;overflow-wrap:anywhere;border:0;border-radius:6px}
.dslyx-reading{margin:auto;user-select:text}
.dslyx-starter .dslyx-draft textarea:not([hidden]){resize:vertical;background:var(--wash);caret-color:var(--dslyx-accent)}
.dslyx-starter textarea[hidden]{display:none}
.dslyx-list{display:grid;grid-template-columns:minmax(0,36%) minmax(0,1fr);gap:10px 20px;grid-template-rows:auto 1fr;align-items:start}
.dslyx-list .dslyx-tools{grid-column:1;margin:0;flex-wrap:nowrap;gap:8px}
.dslyx-list [role=status]{grid-column:1/-1;margin:0;padding-block:12px}
.dslyx-list input{flex:1;min-width:0;width:100%}
.dslyx-tools output{font-variant-numeric:tabular-nums;white-space:nowrap;font-size:.94em}
.dslyx-list ul{grid-column:1;margin:0;padding:0;overscroll-behavior:contain;list-style:none;max-height:20em;overflow:auto}
.dslyx-list li+li{border-top:1px solid var(--rule)}
.dslyx-list button{width:100%;color:inherit;font:inherit;cursor:pointer;padding:12px;background:none;border:0;border-radius:6px;text-align:start;overflow-wrap:anywhere}
.dslyx-list button:focus-visible{outline-offset:-2px}
.dslyx-list button:hover{background:var(--wash)}
.dslyx-list button[aria-pressed=true]{background:var(--dslyx-active);color:var(--dslyx-accent);font-weight:650}
.dslyx-list article{grid-area:1/2/3/3;align-self:stretch;border-inline-start:1px solid var(--rule);padding:6px 0 16px 20px;min-height:8em}
.dslyx-list article h3{margin:0 0 12px;font-size:1.45em;letter-spacing:-.025em;line-height:1.35}
.dslyx-list article p{margin:0;line-height:1.7;white-space:pre-wrap;max-width:64ch}
@container(max-width:440px){
.dslyx-list{grid-template-columns:minmax(0,1fr);gap:12px}
.dslyx-list ul{display:flex;flex-wrap:wrap;max-height:10em;gap:4px}
.dslyx-list li{flex:1 1 42%;min-width:0}
.dslyx-list button{text-align:center}
.dslyx-draft .dslyx-caption{font-size:.93em;gap:4px 10px;margin:5px 0 10px}
.dslyx-starter .dslyx-draft textarea:not([hidden]),.dslyx-reading{padding:.75em;font-size:max(16px,1em);line-height:1.65}
.dslyx-list li+li{border:none}
.dslyx-list article{grid-area:auto;border:none;border-top:1px solid var(--rule);padding:16px 0}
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
    const index = filtered.length ? Math.max(0, filtered.indexOf(choice)) : -1;
    const selected = filtered[index];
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
      const key =
        !search && event.key === "ArrowRight"
          ? "ArrowDown"
          : !search && event.key === "ArrowLeft"
            ? "ArrowUp"
            : event.key;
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

export { validateCategories };

export function persistent(
  ctx,
  React,
  id,
  categories,
  messages,
  render,
  namespace = id,
  { conflictReview = true, experimentalRows = false } = {},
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
  function useProjectedOptions() {
    const view = useEditor(editor);
    const projection = React.useMemo(() => rowProjection(editor, store), [editor, store]);
    const changed = draftIds();
    return {
      ...controls,
      flags: view.values,
      changed,
      projectRows: (page, expand) => projection.project(page, expand, view, changed),
    };
  }
  function useConditionalOptions() {
    const { values: flags, changes } = useEditor(editor);
    return { ...controls, flags, changed: new Set(changes.map((c) => c.id)) };
  }
  // A flat form needs a page render only when membership of the draft changes.
  let draft = new Set();
  function draftIds() {
    const { changes } = editor.getSnapshot();
    if (draft.size !== changes.length || changes.some(({ id }) => !draft.has(id))) {
      draft = new Set(changes.map(({ id }) => id));
    }
    return draft;
  }
  function useFlatOptions() {
    const changed = React.useSyncExternalStore(editor.subscribe, draftIds, draftIds);
    return { ...controls, changed };
  }
  const conditional = categories.some(
    (c) => c.repeat || c.when || c.items.some((item) => item.when),
  );
  createSettingsUI(React).registerPages(ctx, {
    pages: [{ id, label: id, categories }],
    store,
    options: experimentalRows && !render && categories.some(c => c.repeat)
      ? useProjectedOptions
      : conditional ? useConditionalOptions : useFlatOptions,
    expand: categories.some((c) => c.repeat)
      ? (category) => expandRows(category, editor, store)
      : undefined,
  });
}
