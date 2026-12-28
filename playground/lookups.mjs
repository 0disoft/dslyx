// The iframe only exports site and dictionary indices. Never keep interpolated text or arguments.
const bindings = new WeakMap();
const seen = new Map();
if (DSLYX_TRACE) {
  globalThis.__dslyxAt = (site, fn) => {
    const at = bindings.get(fn);
    return at ? at(site) : fn;
  };
  globalThis.__dslyxLookups = () => [...seen.values()];
}
export function track(fn, resolve, labels = false) {
  if (!DSLYX_TRACE || bindings.has(fn)) return fn;
  const make =
    (index) =>
    (key, ...params) => {
      const value = fn(key, ...params);
      const site = index ?? (labels ? DSLYX_TRACE.labels.indexOf(key) : -1);
      if (site >= 0) {
        const id = DSLYX_TRACE.keys.indexOf(key);
        const language = resolve(key);
        seen.set(site + ":" + id + ":" + language, { site, id, language });
      }
      return value;
    };
  const translate = make(null);
  bindings.set(translate, make);
  return translate;
}

export function languageOf(key, locale, messages, common = {}) {
  for (const lang of [locale, "en"]) {
    for (const dict of [messages[lang], common[lang]]) {
      if (dict && Object.hasOwn(dict, key) && typeof dict[key] === "string")
        return dict[key].trim() ? lang : null;
    }
  }
  return null;
}
