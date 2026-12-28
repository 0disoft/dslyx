import React from "react";
import { apply } from "kit-client";
import { languageOf, track } from "./lookups.mjs";

// The create-dsh-kit main slot receives a namespace-bound translator.
function connect(locale) {
  const dictionaries = new Map(),
    releases = [];
  let main;
  const ctx = {
    effect(setup) {
      const release = setup();
      if (typeof release === "function") releases.push(release);
    },
    locale: {
      register(ns, lang, dict) {
        const messages = dictionaries.get(ns) ?? {};
        Object.assign(messages, typeof lang === "string" ? { [lang]: dict } : lang);
        dictionaries.set(ns, messages);
      },
      bind(ns) {
        const resolve = (key) => languageOf(key, locale, dictionaries.get(ns) ?? {});
        return track((key, params = {}) => {
          const lang = resolve(key);
          if (!lang) return key;
          return dictionaries
            .get(ns)
            [lang][key].replace(/\{(\w+)\}/g, (raw, k) =>
              Object.hasOwn(params, k) ? String(params[k]) : raw,
            );
        }, resolve);
      },
    },
    slots: {
      inject(name, setup) {
        if (name === "main") ctx.effect(setup);
      },
      register(slot, Page) {
        if (slot.name === "main") {
          if (main) throw Error("Expected one dsh-kit main slot");
          main = { Page, t: ctx.locale.bind(slot.locale) };
        }
      },
    },
  };
  function dispose() {
    for (const release of releases.splice(0).reverse()) release();
  }
  try {
    apply(ctx);
    if (!main) throw Error("No dsh-kit main slot registered");
    return { ...main, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export default function Kit({ locale }) {
  const session = React.useMemo(() => connect(locale), [locale]);
  React.useEffect(() => session.dispose, [session]);
  return (
    <main data-dslyx-main="">
      <session.Page t={session.t} />
    </main>
  );
}
