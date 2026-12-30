import { test } from "node:test";
import assert from "node:assert/strict";
import { createI18n, common, languages } from "dslyx/i18n";
import { createI18n as separateBundle } from "../src/i18n.mjs?second";

function catalog(extra = []) {
  const listeners = new Set();
  const locales = languages.filter((item) => !["ko", "hi"].includes(item.id) || extra.includes(item.id));
  let active = "en";
  const publish = () => listeners.forEach((fn) => fn());
  return {
    listeners,
    getLocale: () => ({ active, locales: [...locales] }),
    change(id) {
      active = id;
      publish();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    addLanguage(item) {
      assert.ok(!locales.some((l) => l.id === item.id));
      locales.push(item);
      publish();
      return () => {
        assert.ok(locales.includes(item));
        locales.splice(locales.indexOf(item), 1);
        publish();
      };
    },
  };
}
function storage() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key),
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

test("ten self-named languages cover every common key", () => {
  assert.deepEqual(
    languages.map((l) => l.id),
    ["en", "zh", "ko", "ja", "es", "fr", "de", "ru", "pt", "hi"],
  );
  assert.equal(Object.keys(common.en).length, 18);
  const store = createI18n({ pluginId: "terms", storage: null });
  for (const { id, label } of languages) {
    assert.ok(label.trim());
    store.setLanguage(id);
    for (const key of Object.keys(common.en)) {
      assert.ok(common[id][key].trim());
      assert.equal(store.t(key), common[id][key]);
    }
  }
  store.dispose();
});

test("product strings win in the active language and substitutions preserve missing names", () => {
  const store = createI18n({
    pluginId: "panel",
    messages: {
      en: { greeting: "Hi {name} {n}", "common.cancel": "Back" },
      ko: { "common.save": "반영" },
    },
  });
  store.setLanguage("ko");
  assert.equal(store.t("common.save"), "반영");
  assert.equal(store.t("common.cancel"), "취소");
  assert.equal(store.t("greeting"), "Hi {name} {n}");
  assert.equal(store.t("greeting", { name: "$&" }), "Hi $& {n}");
  assert.equal(store.t("constructor"), "constructor");
  assert.throws(() => store.setLanguage("nope"), RangeError);
  assert.equal(store.getSnapshot().locale, "ko");
});

test("automatic source is host, browser, then English with explicit aliases only", () => {
  const host = catalog();
  host.change("zh-Hant");
  const options = { pluginId: "fallback", host, browserLanguages: ["ko-KR", "fr"] };
  const store = createI18n(options);
  assert.deepEqual(store.getSnapshot(), { preference: "auto", locale: "fr", source: "browser" });
  const variant = createI18n({ ...options, aliases: { "ko-KR": "ko", "zh-Hans": "zh" } });
  assert.equal(variant.getSnapshot().locale, "ko");
  host.change("zh-hans");
  assert.deepEqual(variant.getSnapshot(), { preference: "auto", locale: "zh", source: "host" });
  assert.equal(
    createI18n({ pluginId: "empty", browserLanguages: ["pt-BR"] }).getSnapshot().source,
    "default",
  );
  assert.throws(() => createI18n({ pluginId: "bad", aliases: { "zh-Hans": "unknown" } }));
  store.dispose();
  variant.dispose();
});

test("selection survives recreation per plugin and only automatic panels follow the host", () => {
  const host = catalog();
  const opts = { host, storage: storage(), pluginId: "A" };
  const a = createI18n(opts);
  const b = createI18n({ ...opts, pluginId: "B" });
  let changes = 0;
  const stop = a.subscribe(() => changes++);
  const before = a.getSnapshot();
  host.change("en");
  assert.equal(before, a.getSnapshot());
  a.setLanguage("ko");
  assert.equal(host.getLocale().active, "en");
  host.change("fr");
  assert.equal(changes, 1);
  assert.equal(b.getSnapshot().locale, "fr");
  assert.equal(a.getSnapshot().locale, "ko");
  stop();
  a.dispose();
  const reopened = createI18n(opts);
  assert.equal(reopened.getSnapshot().preference, "ko");
  reopened.setLanguage("auto");
  assert.equal(reopened.getSnapshot().locale, "fr");
  reopened.dispose();
  const reset = createI18n(opts);
  assert.equal(reset.getSnapshot().preference, "auto");
  reset.dispose();
  b.dispose();
  assert.equal(host.listeners.size, 0);
});

test("blocked storage and invalid preferences keep a usable picker", () => {
  const fail = () => {
    throw Error("denied");
  };
  for (const getItem of [fail, () => "unknown"]) {
    const store = createI18n({
      pluginId: "restricted",
      storage: { getItem, setItem: fail, removeItem: fail },
    });
    assert.equal(store.getSnapshot().preference, "auto");
    store.setLanguage("ja");
    assert.equal(store.getSnapshot().locale, "ja");
    store.setLanguage("auto");
    store.dispose();
    assert.throws(() => store.setLanguage("en"), /disposed/);
  }
});

test("independent bundles keep one catalog entry until the last user leaves", () => {
  const host = catalog();
  const snapshot = host.getLocale().locales;
  const opts = { host, registerLanguages: true };
  const a = createI18n({ ...opts, pluginId: "A" });
  const b = separateBundle({ ...opts, host: { ...host }, pluginId: "B" });
  const c = createI18n({ ...opts, pluginId: "C" });
  host.change("ko");
  a.dispose();
  a.dispose();
  b.dispose();
  assert.equal(host.getLocale().locales.length, 10);
  assert.equal(c.getSnapshot().locale, "ko");
  c.dispose();
  assert.deepEqual(host.getLocale().locales, snapshot);
  assert.equal(host.listeners.size, 0);
});

test("pre-existing registrations survive, and a failed mount rolls back its additions", () => {
  const host = catalog(["ko"]);
  const before = host.getLocale();
  const store = createI18n({ host, pluginId: "other", registerLanguages: true });
  store.dispose();
  assert.deepEqual(host.getLocale(), before);
  const fresh = catalog();
  const original = fresh.getLocale();
  const add = fresh.addLanguage;
  fresh.addLanguage = (item) => {
    if (item.id === "hi") throw Error("registration failed");
    return add(item);
  };
  assert.throws(
    () => createI18n({ host: fresh, pluginId: "bad", registerLanguages: true }),
    /registration failed/,
  );
  assert.deepEqual(fresh.getLocale(), original);
});

test("catalog registration is opt-in and independent across hosts", () => {
  const left = catalog();
  const right = catalog();
  const original = left.getLocale();
  const local = createI18n({ pluginId: "local", host: left });
  local.setLanguage("hi");
  assert.equal(local.t("common.save"), "सहेजें");
  assert.deepEqual(left.getLocale(), original);
  const a = createI18n({ pluginId: "same", host: left, registerLanguages: true });
  const b = createI18n({ pluginId: "same", host: right, registerLanguages: true });
  a.dispose();
  assert.deepEqual(left.getLocale(), original);
  assert.equal(right.getLocale().locales.length, 10);
  b.dispose();
  local.dispose();
});

test("auto cannot be shadowed by a product alias", () => {
  assert.throws(() => createI18n({ pluginId: "demo", aliases: { auto: "ko" } }), /alias/);
});

test("the automatic picker shows where its language came from", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createLanguageUI } = await import("dslyx/react");
  const { LanguagePicker } = createLanguageUI(React);
  for (const [host, browserLanguages, source] of [
    [catalog(), [], "Host"],
    [undefined, ["ko"], "브라우저"],
    [undefined, [], "Default"],
  ]) {
    const store = createI18n({ pluginId: "origin", host, browserLanguages, storage: null });
    const html = renderToStaticMarkup(React.createElement(LanguagePicker, { store }));
    assert.ok(html.includes("(" + source + ")"));
    store.dispose();
  }
});

test("unsubscribe failure does not strand language registrations or repeat cleanup", () => {
  const host = catalog();
  const before = host.getLocale();
  const failure = new Error("unsubscribe failed");
  let attempts = 0;
  host.subscribe = () => () => {
    attempts++;
    throw failure;
  };
  const store = createI18n({ pluginId: "cleanup", host, registerLanguages: true });
  assert.throws(() => store.dispose(), (e) => e === failure);
  assert.deepEqual(host.getLocale(), before);
  store.dispose();
  assert.equal(attempts, 1);
});

test("failed language setup preserves its cause and attempts every rollback", () => {
  const host = catalog();
  const before = host.getLocale();
  const setup = new Error("subscription failed");
  const cleanup = new Error("release failed");
  const add = host.addLanguage;
  host.subscribe = () => {
    throw setup;
  };
  host.addLanguage = (item) => {
    const remove = add(item);
    return () => {
      remove();
      if (item.id === "hi") throw cleanup;
    };
  };
  assert.throws(
    () => createI18n({ pluginId: "rollback", host, registerLanguages: true }),
    (error) => {
      assert.equal(error.cause, setup);
      assert.deepEqual(error.errors, [setup, cleanup]);
      return true;
    },
  );
  assert.deepEqual(host.getLocale(), before);
});

test("a failed post-registration lookup releases both current and earlier languages", () => {
  for (const failRemoval of [false, true]) {
    const host = catalog();
    const before = host.getLocale();
    const read = host.getLocale;
    const add = host.addLanguage;
    const lookup = new Error("catalog unavailable");
    const rollback = new Error("release failed");
    let unavailable = false;
    host.getLocale = () => {
      if (unavailable) throw lookup;
      return read();
    };
    host.addLanguage = (item) => {
      const remove = add(item);
      if (item.id !== "hi") return remove;
      unavailable = true;
      return () => {
        remove();
        if (failRemoval) throw rollback;
      };
    };
    assert.throws(
      () => createI18n({ pluginId: "lookup", host, registerLanguages: true }),
      (error) => {
        if (!failRemoval) return error === lookup;
        assert.equal(error.cause, lookup);
        assert.deepEqual(error.errors, [lookup, rollback]);
        return true;
      },
    );
    assert.deepEqual(read(), before);
  }
});
