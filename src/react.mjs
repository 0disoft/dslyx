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
        "aria-label": label ?? store.t("common.language"),
        lang: locale,
        value: preference,
        style: { maxWidth: "100%", minWidth: 0, font: "inherit" },
        onChange: (event) => store.setLanguage(event.currentTarget.value),
      },
      h(
        "option",
        { value: "auto" },
        store.t("common.auto") + (origin ? " · " + active.label + " (" + origin + ")" : ""),
      ),
      languages.map(({ id, label }) => h("option", { key: id, value: id, lang: id }, label)),
    );
  }
  return { LanguagePicker, useLanguage };
}

const styles = `
.dslyx-page {box-sizing:border-box;max-width:100%;color:inherit; font:inherit; padding:clamp(12px,3%,28px); overflow-wrap:anywhere; min-width:0}
.dslyx-page :is(button,input,select) {font:inherit;color:inherit;max-width:100%;box-sizing:border-box}
.dslyx-page :is(select,input[role=combobox],input[type=number],input[type=text]) {border:1px solid color-mix(in srgb,currentColor 25%,transparent);border-radius:6px;padding:6px 9px;background:transparent}
.dslyx-page :is(button,select,[role=option]) {cursor:pointer}
.dslyx-page :focus-visible {outline:2px solid currentColor;outline-offset:2px}
.dslyx-head,.dslyx-tabs,.dslyx-actions,.dslyx-row {display:flex;align-items:center;flex-wrap:wrap;gap:10px 16px}
.dslyx-head h2 {font-size:1.25em;margin:0;flex:1 1 auto}
.dslyx-head small,.dslyx-row small {font-size:0.875rem;opacity:.78;font-weight:400}
.dslyx-tabs {margin-top:14px;border-bottom:1px solid color-mix(in srgb,currentColor 18%,transparent)}
.dslyx-tabs button {background:transparent;border:0;border-bottom:2px solid transparent;padding:8px 0}
.dslyx-tabs button[aria-selected=true] {font-weight:600;border-color:currentColor}
.dslyx-page input[role=combobox] {margin:16px 0 6px;width:100%}
.dslyx-page [role=listbox] {max-height:12em;overflow:auto}
.dslyx-page [role=option] {padding:7px 10px}
.dslyx-page [role=option]:is(:hover,[aria-selected=true]) {background:color-mix(in srgb,currentColor 12%,transparent)}
.dslyx-row {padding:14px 0;border-bottom:1px solid color-mix(in srgb,currentColor 14%,transparent);scroll-margin:12px}
.dslyx-row>div:first-child {flex:1 1 12em;min-width:0}
.dslyx-row small {display:block;margin-top:4px}
.dslyx-actions {margin-top:18px;justify-content:flex-end}
.dslyx-field {display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;max-width:100%;min-width:0}
.dslyx-field [role=alert] {flex-basis:100%;text-align:end}
.dslyx-field button,.dslyx-actions>button {border:0;border-radius:7px;padding:7px 14px;background:color-mix(in srgb,currentColor 9%,transparent)}
.dslyx-field button:hover,.dslyx-actions>button:hover {background:color-mix(in srgb,currentColor 15%,transparent)}
.dslyx-row input[type=checkbox] {width:18px;height:18px;cursor:pointer}
`;

export function createSettingsUI(React) {
  const h = React.createElement;
  const { LanguagePicker, useLanguage } = createLanguageUI(React);

  function Search({ categories, store, jump, prefix }) {
    const [query, setQuery] = React.useState("");
    const [active, setActive] = React.useState(null);
    const [open, setOpen] = React.useState(false);
    const results = searchItems(categories, query, store.t);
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
      null,
      h("input", {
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
            store.t(result.item.label),
          ),
        ),
      ),
      expanded && !results.length && h("div", { role: "status" }, store.t("common.search"), " · 0"),
    );
  }

  function SettingsPage({ page, store, version, flags, renderItem, actions }) {
    const { locale } = useLanguage(store);
    const prefix = React.useId();
    const categories = visibleCategories(page, flags);
    const [selected, select] = React.useState(null);
    const current = categories.find((c) => c.id === selected) ?? categories[0];
    const multiple = categories.length > 1;
    const tabId = (id) => prefix + "-tab-" + id;
    const panelId = (id) => prefix + "-panel-" + id;
    const rowId = (id) => prefix + "-item-" + id;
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
    const locate = (id) => {
      const category = categories.find((c) => c.items.some((item) => item.id === id));
      return category ? () => jump({ category, item: { id } }) : undefined;
    };
    function onTab(event, index) {
      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = categories[moveIndex(event.key, index, categories.length)];
      select(next.id);
      document.getElementById(tabId(next.id))?.focus();
    }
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
      multiple &&
        h(
          "div",
          { className: "dslyx-tabs", role: "tablist", "aria-label": title },
          categories.map((category, index) =>
            h(
              "button",
              {
                type: "button",
                role: "tab",
                id: tabId(category.id),
                key: category.id,
                "aria-controls": panelId(category.id),
                "aria-selected": current.id === category.id,
                tabIndex: current.id === category.id ? 0 : -1,
                onClick: () => select(category.id),
                onKeyDown: (e) => onTab(e, index),
              },
              store.t(category.label),
            ),
          ),
        ),
      current && h(Search, { categories, store, jump, prefix }),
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
          category.items.map((item) =>
            h(
              "div",
              {
                key: item.id,
                id: rowId(item.id),
                className: "dslyx-row",
                tabIndex: -1,
              },
              h(
                "div",
                null,
                h("label", { htmlFor: rowId(item.id) + "-control" }, store.t(item.label)),
                item.description && h("small", null, store.t(item.description)),
              ),
              renderItem?.({ item, category, store, controlId: rowId(item.id) + "-control" }),
            ),
          ),
        ),
      ),
      actions && h("footer", { className: "dslyx-actions" }, actions({ store, page, locate })),
    );
  }

  function registerPages(ctx, { pages, store, version, options }) {
    for (const [index, page] of definePages(pages).entries()) {
      const view = () => h(SettingsPage, { ...options?.(page), page, store, version });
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
