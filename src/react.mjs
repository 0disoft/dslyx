import { languages } from "./messages.mjs";

// Use the shell's React instance. No bundled React or global DOM mount.
export function createLanguageUI(React) {
  const h = React.createElement;
  function useLanguage(store) {
    return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  }
  function LanguagePicker({ store, label, className }) {
    const { preference, locale } = useLanguage(store);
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
      h("option", { value: "auto" }, store.t("common.auto") + " · " + active.label),
      languages.map(({ id, label }) => h("option", { key: id, value: id, lang: id }, label)),
    );
  }
  return { LanguagePicker, useLanguage };
}
