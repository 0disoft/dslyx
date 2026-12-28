import { definePages } from "./pages.mjs";
import { defineFields } from "./fields.mjs";
import { createEditor } from "./settings.mjs";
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

export const starterStyles = `
.dslyx-starter{padding:clamp(12px,3%,28px);overflow-wrap:anywhere;container-type:inline-size;--wash:color-mix(in srgb,currentColor 8%,transparent);--line:color-mix(in srgb,currentColor 16%,transparent)}
.dslyx-starter>.dslyx-title{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding-bottom:16px;border-bottom:1px solid var(--line);margin-bottom:18px}
.dslyx-title h2{margin:0;font-size:1.32em;letter-spacing:-.025em}
.dslyx-title select,.dslyx-list input,.dslyx-starter textarea{background:var(--wash);border:none;color:inherit;border-radius:6px;padding:9px 12px;font:inherit;box-sizing:border-box;max-width:100%}
.dslyx-starter :focus-visible{outline:2px solid currentColor;outline-offset:2px}
.dslyx-starter textarea{display:block;width:100%;min-height:12em;resize:vertical;line-height:1.65;padding:16px}
.dslyx-list{display:grid;grid-template-columns:minmax(0,36%) minmax(0,1fr);gap:14px 22px}
.dslyx-list input{grid-column:1/-1;width:100%}
.dslyx-list ul{margin:0;padding:0;list-style:none;max-height:20em;overflow:auto}
.dslyx-list button{width:100%;color:inherit;font:inherit;cursor:pointer;padding:10px 12px;background:none;border:0;border-radius:6px;text-align:start;overflow-wrap:anywhere}
.dslyx-list button:focus-visible{outline-offset:-2px}
.dslyx-list button:hover{background:var(--wash)}
.dslyx-list button[aria-pressed=true]{background:color-mix(in srgb,#8071ee 18%,transparent);font-weight:650}
.dslyx-list article{border-inline-start:1px solid var(--line);padding:6px 0 6px 22px}
.dslyx-list article h3{margin:0 0 8px;font-size:1.12em}
.dslyx-list article p{margin:0;line-height:1.6}
@container(max-width:440px){
.dslyx-list{grid-template-columns:minmax(0,1fr)}
.dslyx-list ul{max-height:9em}
.dslyx-list article{border:none;border-top:1px solid var(--line);padding:14px 0}
.dslyx-title select{width:100%}
}
`;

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
  function List({ store }) {
    const [choice, select] = React.useState(rows[0]);
    const [query, search] = React.useState("");
    const filtered = rows.filter((row) => row.title.toLowerCase().includes(query.trim().toLowerCase()));
    const selected = filtered.includes(choice) ? choice : filtered[0];
    return h(
      "div",
      { className: "dslyx-list" },
      h("input", {
        type: "search",
        placeholder: store.t("common.search"),
        "aria-label": store.t("common.search"),
        value: query,
        onChange: (e) => search(e.target.value),
      }),
      h(
        "ul",
        null,
        filtered.map((row) =>
          h(
            "li",
            { key: row.id },
            h(
              "button",
              { type: "button", "aria-pressed": selected?.id === row.id, onClick: () => select(row) },
              row.title,
            ),
          ),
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
  definePages([{ id: "settings", label: "Settings", categories }]);
  defineFields(categories.flatMap((category) => category.items));
  return categories;
}

export function persistent(ctx, React, id, categories) {
  const { store } = language(ctx, React, id);
  const editor = createEditor({
    form: ctx.configForms.get(id),
    fields: categories.flatMap((category) => category.items),
  });
  ctx.effect(() => () => editor.dispose());
  const { Field, Review } = createFormUI(React);
  createSettingsUI(React).registerPages(ctx, {
    pages: [{ id, label: id, categories }],
    store,
    options: () => ({
      renderItem: ({ item, controlId }) =>
        React.createElement(Field, { editor, store, id: item.id, controlId }),
      actions: ({ locate }) => React.createElement(Review, { editor, store, locate }),
    }),
  });
}
