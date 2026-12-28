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

export function custom(ctx, React, id, Body, messages) {
  const { store, LanguagePicker, useLanguage } = language(ctx, React, id, messages);
  const h = React.createElement;
  function Panel() {
    const { locale } = useLanguage(store);
    return h(
      "section",
      { lang: locale, style: { padding: 16, overflowWrap: "anywhere" } },
      h("h2", null, id),
      h(LanguagePicker, { store }),
      h(Body, { store }),
    );
  }
  registerSurfaces(ctx, { id, settings: Panel });
}

export function listBody(React, rows) {
  const h = React.createElement;
  function List({ store }) {
    const [selected, select] = React.useState(rows[0]);
    const [query, search] = React.useState("");
    return h(
      React.Fragment,
      null,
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
        rows
          .filter((row) => row.title.toLowerCase().includes(query.toLowerCase()))
          .map((row) =>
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
      actions: () => React.createElement(Review, { editor, store }),
    }),
  });
}
