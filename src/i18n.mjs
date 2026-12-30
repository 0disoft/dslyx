import { languages, common } from "./messages.mjs";
export { languages, common };

// Cordis may hand each plugin a separate context proxy. Both supported hosts
// retain the catalog entry itself across snapshots. Share only our own entries
// across independently bundled copies in this browser realm.
function acquire(host, language) {
  const symbol = Symbol.for("dslyx.language-leases.v1");
  const leases = (globalThis[symbol] ??= new WeakMap());
  const find = () => host.getLocale().locales.find((item) => item.id.toLowerCase() === language.id);
  let entry = find();
  if (!entry) {
    const remove = host.addLanguage({ ...language, fallback: "en" });
    try {
      entry = find();
      if (!entry) throw Error("Registration did not expose " + language.id);
      leases.set(entry, { count: 0, remove });
    } catch (error) {
      // The caller cannot release this registration until acquire returns.
      try {
        remove();
      } catch (rollback) {
        throw new AggregateError([error, rollback], "Language registration rollback failed", {
          cause: error,
        });
      }
      throw error;
    }
  }
  const lease = leases.get(entry);
  if (!lease) return; // The host or a third party owns this definition.
  lease.count++;
  return () => {
    if (--lease.count === 0) {
      leases.delete(entry);
      lease.remove();
    }
  };
}

function localStorageOrNull() {
  try {
    return globalThis.window?.localStorage;
  } catch {
    return null;
  }
}

export function createI18n({
  pluginId,
  host,
  messages = {},
  aliases = {},
  registerLanguages = false,
  storage = localStorageOrNull(),
  browserLanguages = globalThis.navigator?.languages ?? [],
}) {
  if (typeof pluginId !== "string" || !pluginId.trim()) throw TypeError("Expected pluginId");
  const key = "dslyx.ui-language:" + pluginId;
  const ids = new Map(languages.map(({ id }) => [id, id]));
  for (const [tag, id] of Object.entries(aliases)) {
    const normalized = tag.toLowerCase();
    if (
      !tag.trim() ||
      normalized === "auto" ||
      ids.has(normalized) ||
      !languages.some((lang) => lang.id === id)
    ) {
      throw RangeError("Invalid language alias " + tag);
    }
    ids.set(normalized, id);
  }
  const match = (tag) => typeof tag === "string" && ids.get(tag.toLowerCase());
  let preference = "auto";
  try {
    preference = match(storage?.getItem(key)) || "auto";
  } catch {
    /* session only */
  }

  function resolve() {
    if (preference !== "auto") return { preference, locale: preference, source: "plugin" };
    const active = match(host?.getLocale().active);
    if (active) return { preference, locale: active, source: "host" };
    for (const tag of browserLanguages) {
      const locale = match(tag);
      if (locale) return { preference, locale, source: "browser" };
    }
    return { preference, locale: "en", source: "default" };
  }

  const listeners = new Set();
  const releases = [];
  let disposed = false;
  let snapshot = resolve();
  function update() {
    if (disposed) return;
    const next = resolve();
    if (
      next.locale === snapshot.locale &&
      next.source === snapshot.source &&
      next.preference === snapshot.preference
    )
      return;
    snapshot = Object.freeze(next);
    for (const notify of listeners) notify();
  }
  function cleanup() {
    const errors = [];
    if (disposed) return errors;
    disposed = true;
    listeners.clear();
    for (const release of releases.splice(0).reverse()) {
      try {
        release();
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }
  function dispose() {
    const errors = cleanup();
    if (errors.length === 1) throw errors[0];
    if (errors.length) throw new AggregateError(errors, "Language store cleanup failed");
  }
  try {
    if (registerLanguages) {
      if (!host) throw TypeError("Language registration requires a host");
      for (const language of languages) {
        if (language.id === "en") continue;
        const release = acquire(host, language);
        if (release) releases.push(release);
      }
    }
    snapshot = Object.freeze(resolve());
    if (host) releases.push(host.subscribe(update));
  } catch (error) {
    const errors = cleanup();
    if (errors.length)
      throw new AggregateError([error, ...errors], "Language store setup and cleanup failed", {
        cause: error,
      });
    throw error;
  }
  function setLanguage(value) {
    if (disposed) throw Error("Language store disposed");
    const next = value === "auto" ? value : match(value);
    if (!next) throw RangeError("Unsupported language " + value);
    preference = next;
    try {
      if (next === "auto") storage?.removeItem(key);
      else storage?.setItem(key, next);
    } catch {
      /* keep working with the in-memory preference */
    }
    update();
  }
  function t(id, params = undefined) {
    for (const lang of [snapshot.locale, "en"]) {
      for (const dict of [messages[lang], common[lang]]) {
        if (dict && Object.hasOwn(dict, id) && typeof dict[id] === "string") {
          if (params === undefined) return dict[id];
          return dict[id].replace(/\{(\w+)\}/g, (token, name) =>
            Object.hasOwn(params, name) ? String(params[name]) : token,
          );
        }
      }
    }
    return id;
  }
  return {
    t,
    setLanguage,
    dispose,
    getSnapshot: () => snapshot,
    subscribe(notify) {
      if (!disposed) listeners.add(notify);
      return () => listeners.delete(notify);
    },
  };
}
