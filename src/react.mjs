export { renderSelect } from "./select.mjs";
import { orderId } from "./rows.mjs";
import { withPanelStyles, languageFont, languageOptionStyle } from "./panel-styles.mjs";
import { definePages, visibleCategories, searchItems, moveIndex } from "./pages.mjs";
import { languages } from "./messages.mjs";

const sources = {
  en: ["Host", "Browser", "Default"],
  zh: ["宿主", "浏览器", "默认"],
  ko: ["호스트", "브라우저", "기본값"],
  ja: ["ホスト", "ブラウザー", "既定"],
  es: ["Anfitrión", "Navegador", "Predeterminado"],
  fr: ["Hôte", "Navigateur", "Par défaut"],
  de: ["Host", "Browser", "Standard"],
  ru: ["Хост", "Браузер", "По умолчанию"],
  pt: ["Host", "Navegador", "Padrão"],
  hi: ["होस्ट", "ब्राउज़र", "डिफ़ॉल्ट"],
};

// Use the shell's React instance. No bundled React or global DOM mount.
export function createLanguageUI(React) {
  const h = React.createElement;
  function useLanguage(store) {
    return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  }
  function LanguagePicker({ store, label, className }) {
    const { preference, locale, source } = useLanguage(store);
    const origin = sources[locale][["host", "browser", "default"].indexOf(source)];
    const active = languages.find((item) => item.id === locale);
    return h(
      "select",
      {
        className,
        "data-dslyx-select": "language",
        "aria-label": label ?? store.t("common.language"),
        lang: locale,
        value: preference,
        style: {
          maxWidth: "100%", minWidth: 0, fontFamily: languageFont,
          fontSize: "inherit", fontWeight: "inherit", lineHeight: 1.5, paddingBlock: "0.5em",
        },
        onChange: (event) => store.setLanguage(event.currentTarget.value),
      },
      h(
        "option",
        { value: "auto", style: languageOptionStyle },
        store.t("common.auto") + (origin ? " · " + active.label + " (" + origin + ")" : ""),
      ),
      languages.map(({ id, label }) => h("option", { key: id, value: id, lang: id, style: languageOptionStyle }, label)),
    );
  }
  return { LanguagePicker, useLanguage };
}

const styles = /* @__PURE__ */ withPanelStyles(`
.dslyx-page :is(button,input,select){font:inherit;color:inherit;max-width:100%;min-width:0;box-sizing:border-box}
.dslyx-page :is(button,select,[role=option]){cursor:pointer}
.dslyx-page button{border:0;border-radius:7px;padding:8px 14px;background:var(--wash);font-weight:550}
.dslyx-page button:disabled{cursor:default;opacity:.55}
.dslyx-page :is(button:not(:disabled),select):hover{background:var(--rule)}
.dslyx-tabs,.dslyx-page .dslyx-actions,.dslyx-row{display:flex;align-items:center;flex-wrap:wrap;gap:10px 16px}
.dslyx-head small,.dslyx-row small{font-size:.88em;opacity:.8;font-weight:400}
.dslyx-navigation{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;margin:0;padding-bottom:8px;border-bottom:1px solid var(--rule)}
.dslyx-search{flex:1 1 13em;min-width:0}
.dslyx-search [role=status]{font-size:.85em;margin-top:6px}
.dslyx-tabs{flex:2 1 16em;gap:4px 6px}
.dslyx-tabs button{background:transparent;padding:10px 12px;border-radius:0;opacity:.88}
.dslyx-tabs button[aria-selected=true]{font-weight:650;color:var(--dslyx-accent);box-shadow:inset 0 -3px currentColor;opacity:1}
@media(forced-colors:active){.dslyx-tabs button[aria-selected=true]{text-decoration:underline}}
.dslyx-tabs button[data-changed]::after{content:attr(data-count);margin-inline-start:.5em;font-size:.87em;color:var(--dslyx-accent);font-weight:700;font-variant-numeric:tabular-nums}
.dslyx-row[data-changed]>div:first-child label::after{content:"";display:inline-block;margin-inline-start:.5em;width:.45em;height:.45em;border-radius:50%;background:var(--dslyx-accent);vertical-align:middle}
.dslyx-page .dslyx-actions:has(.dslyx-change){border-top:1px solid var(--rule);padding:12px;background:var(--wash)}
.dslyx-page input[role=combobox]{width:100%;padding:9px 12px}
.dslyx-page [role=listbox]{max-height:14em;overflow:auto;overscroll-behavior:contain}
.dslyx-page [role=option][aria-selected=true]{color:var(--dslyx-accent);font-weight:650}
.dslyx-page [role=option]{padding:8px 12px;border-radius:5px}
.dslyx-page [role=option]:is(:hover,[aria-selected=true]){background:var(--dslyx-active)}
.dslyx-row[data-changed]{background:var(--dslyx-active)}
.dslyx-row{padding:12px 6px;border-bottom:1px solid var(--rule);scroll-margin:12px}
.dslyx-row>div:first-child{flex:1 1 11em;min-width:0}
.dslyx-row label{font-weight:550}
.dslyx-row small{display:block;margin-top:3px}
.dslyx-page .dslyx-actions{margin-top:16px;justify-content:flex-end;gap:8px}
.dslyx-page .dslyx-actions>button:last-child:not(:only-child){background:var(--dslyx-accent);color:light-dark(white,#162237)}
.dslyx-page .dslyx-actions>button:last-child:not(:only-child):hover:not(:disabled){background:color-mix(in srgb,var(--dslyx-accent) 88%,black)}
.dslyx-page .dslyx-change button{background:none;text-decoration:underline;text-underline-offset:3px;padding:0;color:var(--dslyx-accent)}
.dslyx-page .dslyx-actions legend{padding:0 0 4px;font-weight:500}
.dslyx-page .dslyx-actions small{display:block;margin-bottom:3px;font-size:.88em;opacity:.84}
.dslyx-page .dslyx-actions label{padding-block:5px;cursor:pointer}
.dslyx-page .dslyx-actions input[type=radio]{accent-color:var(--dslyx-accent)}
.dslyx-page .dslyx-actions label:has(:checked){font-weight:650;color:var(--dslyx-accent)}
.dslyx-page .dslyx-actions label:has(:disabled){cursor:default;opacity:.65}
.dslyx-page .dslyx-restores{width:100%;justify-content:flex-end}
.dslyx-page .dslyx-restores small{margin-inline-end:auto}
.dslyx-page .dslyx-restores button{font-size:.94em;color:var(--dslyx-accent);padding:6px 10px}
.dslyx-page .dslyx-row:has([data-row-key]){margin-top:12px;padding:10px 0 3px;border:0}
.dslyx-page .dslyx-row:has([data-row-key]) label{font-variant-numeric:tabular-nums;font-weight:650}
.dslyx-page .dslyx-row:has([data-add-group]){border:0}
.dslyx-page [data-add-group]{color:var(--dslyx-accent)}
.dslyx-field{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;max-width:100%;min-width:0}
.dslyx-field button{padding:6px 9px;font-size:.88em;background:none}
.dslyx-field [role=alert]{flex-basis:100%;text-align:end}
.dslyx-page .dslyx-issue,.dslyx-page [role=alert]{display:block;color:light-dark(#ad361c,#ffb297);font-weight:550;margin-block:4px}
.dslyx-row input[type=checkbox]{width:19px;height:19px;cursor:pointer;accent-color:var(--dslyx-accent)}
.dslyx-row input[type=number]{width:8em;text-align:end;font-variant-numeric:tabular-nums}
.dslyx-page input::placeholder,.dslyx-starter input::placeholder{color:inherit;opacity:.68}
@media(forced-colors:none){
 .dslyx-field>input[type=checkbox]{appearance:none;width:40px;height:23px;margin:0;padding:3px;border:0;background:light-dark(#667b76,#819590);border-radius:16px}
 .dslyx-field>input[type=checkbox]::before{content:"";display:block;width:17px;height:17px;border-radius:50%;background:light-dark(white,#122b25)}
 .dslyx-field>input[type=checkbox]:checked{background:var(--dslyx-accent)}
 .dslyx-field>input[type=checkbox]:checked::before{margin-inline-start:auto}
 .dslyx-field>input[type=checkbox]:disabled{cursor:default;opacity:.65}
}
@container (max-width:410px){
 .dslyx-actions{--dslyx-review-columns:minmax(0,1fr)}
 .dslyx-comparison{display:grid;grid-template-columns:44% minmax(0,1fr);align-items:baseline;gap:8px}
 .dslyx-field:not(:has(input[type=checkbox])){width:100%;justify-content:flex-start}
 .dslyx-field [role=alert]{text-align:start}
 .dslyx-navigation{margin:10px 0 0;gap:6px}
 .dslyx-tabs button{flex:1 1 auto}
 .dslyx-row{gap:6px 10px;padding:11px 2px}
 .dslyx-actions .dslyx-change{width:100%}
 .dslyx-field>input:not([type=checkbox]),.dslyx-field>select{flex:1 1 8em;min-width:0}
 .dslyx-field input[type=number]{text-align:start}
 .dslyx-page .dslyx-restores{justify-content:flex-start}
}
`);

export function createSettingsUI(React) {
  const h = React.createElement;
  const { LanguagePicker, useLanguage } = createLanguageUI(React);

  function Search({ categories, store, jump, prefix }) {
    const [query, setQuery] = React.useState("");
    const [active, setActive] = React.useState(null);
    const [open, setOpen] = React.useState(false);
    const results = React.useMemo(
      () => searchItems(categories, query, store.t),
      [categories, query, store, store.getSnapshot()],
    );
    const index = results.findIndex((r) => r.item.id === active);
    const expanded = open && Boolean(query.trim());
    const listId = prefix + "-matches";
    const optionId = (id) => listId + "-" + id;
    React.useLayoutEffect(() => {
      if (expanded && index >= 0)
        document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
    }, [expanded, active, index]);
    function choose(result) {
      setQuery("");
      setActive(null);
      setOpen(false);
      jump(result);
    }
    function onKeyDown(event) {
      if (event.nativeEvent.isComposing) return;
      const { key } = event;
      if (key === "Escape" && query) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        setQuery("");
        setActive(null);
      } else if (results.length && ["ArrowDown", "ArrowUp"].includes(key)) {
        event.preventDefault();
        setOpen(true);
        const next =
          index < 0
            ? key === "ArrowDown"
              ? 0
              : results.length - 1
            : moveIndex(key, index, results.length);
        setActive(results[next].item.id);
      } else if (key === "Enter" && expanded && results.length) {
        event.preventDefault();
        choose(results[Math.max(index, 0)]);
      }
    }
    return h(
      "div",
      { className: "dslyx-search" },
      h("input", {
        type: "search",
        role: "combobox",
        value: query,
        autoComplete: "off",
        placeholder: store.t("common.search"),
        "aria-label": store.t("common.search"),
        "aria-autocomplete": "list",
        "aria-expanded": expanded && results.length > 0,
        "aria-controls": listId,
        "aria-activedescendant": expanded && index >= 0 ? optionId(active) : undefined,
        onChange: (e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(null);
        },
        onFocus: () => setOpen(true),
        onBlur: () => setOpen(false),
        onKeyDown,
      }),
      h(
        "div",
        {
          id: listId,
          role: "listbox",
          "aria-label": store.t("common.search"),
          hidden: !expanded || !results.length,
        },
        results.map((result) =>
          h(
            "div",
            {
              role: "option",
              key: result.item.id,
              id: optionId(result.item.id),
              "aria-selected": active === result.item.id,
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => choose(result),
            },
            store.t(result.category.label),
            " › ",
            result.item.display ?? store.t(result.item.label),
          ),
        ),
      ),
      expanded && h("div", { role: "status" }, store.t("common.search"), " · ", results.length),
    );
  }

  function SettingsPage({
    page,
    store,
    version,
    flags,
    renderItem,
    actions,
    expand = undefined,
    changed = undefined,
    projectRows = undefined,
  }) {
    const { locale } = useLanguage(store);
    const prefix = React.useId();
    const projected = projectRows?.(page, expand);
    const categories = projected?.categories ?? visibleCategories(
      expand ? { ...page, categories: page.categories.map(expand) } : page,
      flags,
    );
    const [selected, select] = React.useState(null);
    const current = categories.find((c) => c.id === selected) ?? categories[0];
    const multiple = categories.length > 1;
    const tabId = (id) => prefix + "-tab-" + id;
    const panelId = (id) => prefix + "-panel-" + id;
    // A valid item ID can itself end in a generated suffix such as "-control".
    const rowId = (id) => prefix + "-item-" + id.length + "-" + id;
    const [target, focus] = React.useState(null);
    React.useLayoutEffect(() => {
      if (!target) return;
      const row = document.getElementById(rowId(target));
      const input = row?.querySelector(
        "input:not([disabled],[type=hidden]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),a[href]",
      );
      (input instanceof HTMLElement ? input : row)?.focus();
      focus(null);
    }, [target]);
    function jump({ category, item }) {
      select(category.id);
      focus(item.id);
    }
    let categoryByItem;
    const locate = (id) => {
      if (!categoryByItem) {
        categoryByItem = new Map();
        for (const category of categories)
          for (const item of category.items)
            if (!categoryByItem.has(item.id)) categoryByItem.set(item.id, category);
      }
      const category = categoryByItem.get(id);
      return category ? () => jump({ category, item: { id } }) : undefined;
    };
    function onTab(event, index) {
      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = categories[moveIndex(event.key, index, categories.length)];
      select(next.id);
      document.getElementById(tabId(next.id))?.focus();
    }
    const changes = (category) =>
      projected?.counts.get(category) ?? (changed &&
      category.items.reduce(
        (total, item) => total + Number(changed.has(item.id)),
        Number(changed.has(orderId(category))),
      ));
    const title = store.t(page.label);
    return h(
      "section",
      { className: "dslyx-page", lang: locale, "aria-label": title },
      h("style", null, styles),
      h(
        "header",
        { className: "dslyx-head" },
        h("h2", null, title, version && h("small", null, " ", version)),
        h(LanguagePicker, { store }),
      ),
      h(
        "div",
        { className: "dslyx-navigation" },
        multiple &&
          h(
            "div",
            { className: "dslyx-tabs", role: "tablist", "aria-label": title },
            categories.map((category, index) => {
              const count = changes(category);
              const label = store.t(category.label);
              return h(
                "button",
                {
                  type: "button",
                  role: "tab",
                  "aria-label": label,
                  "aria-description": count ? "+" + count : undefined,
                  id: tabId(category.id),
                  key: category.id,
                  "aria-controls": panelId(category.id),
                  "aria-selected": current.id === category.id,
                  "data-changed": count ? true : undefined,
                  "data-count": count || undefined,
                  tabIndex: current.id === category.id ? 0 : -1,
                  onClick: () => select(category.id),
                  onKeyDown: (e) => onTab(e, index),
                },
                label,
              );
            }),
          ),
        current && h(Search, { categories, store, jump, prefix }),
      ),
      categories.map((category) =>
        h(
          "div",
          {
            key: category.id,
            id: panelId(category.id),
            role: multiple ? "tabpanel" : undefined,
            "aria-labelledby": multiple ? tabId(category.id) : undefined,
            hidden: current.id !== category.id,
          },
          category.items.map((item) => {
            const build = () => h(
              "div",
              {
                key: item.id,
                id: rowId(item.id),
                className: "dslyx-row",
                "data-changed": changed?.has(item.id) || undefined,
                tabIndex: -1,
              },
              h(
                "div",
                null,
                h(
                  "label",
                  { htmlFor: rowId(item.id) + "-control" },
                  item.display ?? store.t(item.label),
                ),
                item.description && h("small", null, store.t(item.description)),
              ),
              renderItem?.({ item, category, store, controlId: rowId(item.id) + "-control" }),
            );
            return projected && category.repeat ? projected.row(item, rowId(item.id), build) : build();
          }),
        ),
      ),
      actions && h("footer", { className: "dslyx-actions" }, actions({ store, page, locate })),
    );
  }

  function registerPages(ctx, { pages, store, version, options, expand = undefined }) {
    for (const [index, page] of definePages(pages).entries()) {
      const view = () => h(SettingsPage, { ...options?.(page), page, store, version, expand });
      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          {
            name: "settings.section",
            id: page.id,
            order: 90 + index,
            label: () => store.t(page.label),
          },
          view,
        ),
      );
    }
  }
  return { SettingsPage, registerPages };
}
export { createFormUI } from "./form-ui.mjs";
