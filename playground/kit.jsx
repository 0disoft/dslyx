import { guard } from "./services.mjs";
import React from "react";
import catalog from "dslyx-preview-catalog";
import loaders from "dslyx-preview-loaders";
import { languageOf, track } from "./lookups.mjs";

function connect(row, module, locale) {
  const dictionaries = new Map(),
    listeners = new Set(),
    releases = [],
    slots = new Map();
  const ctx = guard({
    effect(setup) {
      const release = setup();
      if (typeof release === "function") releases.push(release);
    },
    locale: guard(
      {
        getLocale: () => ({ active: locale }),
        subscribe(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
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
      "locale.",
    ),
    slots: guard(
      {
        inject(name, setup) {
          if (wanted.includes(name)) ctx.effect(setup);
        },
        register(slot, Page) {
          const id = slot.name === "main" ? slot.key : slot.id;
          if (!wanted.includes(slot.name) || (row.id && id !== row.id)) return;
          if (
            row.kind === "kit" &&
            catalog.some((item) => item.kind === "sidebar" && item.id === id)
          )
            return;
          if (slots.has(slot.name)) throw Error("Duplicate preview registration: " + slot.name);
          slots.set(slot.name, { Page, t: ctx.locale.bind(slot.locale) });
          return () => slots.delete(slot.name);
        },
      },
      "slots.",
    ),
  });
  const wanted =
    row.kind === "sidebar"
      ? ["main", "sidebar.panellist"]
      : row.kind === "kit"
        ? ["main"]
        : row.kind === "composer"
          ? ["conversation.input.right"]
          : ["settings.section"];
  function dispose() {
    for (const release of releases.splice(0).reverse()) release();
    listeners.clear();
  }
  try {
    if (row.source === "kit") module.apply(ctx);
    else if (row.source === "generated") module.mountSurfaces(ctx, React);
    else module.mount(ctx, React, CUSTOM);
    for (const slot of wanted)
      if (!slots.has(slot))
        throw Error("등록된 화면을 찾을 수 없습니다. " + slot + " · " + (row.id ?? row.key));
    return {
      ...slots.get(wanted[0]),
      Icon: slots.get("sidebar.panellist")?.Page,
      dispose,
      language(next) {
        if (locale !== next) {
          locale = next;
          for (const notify of listeners) notify();
          return true;
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

function Mounted({ row, module, locale, theme, width, scenario }) {
  const [session, set] = React.useState(null);
  React.useLayoutEffect(() => {
    const current = connect(row, module, locale);
    set(current);
    return current.dispose;
  }, [row, module]);
  React.useLayoutEffect(() => {
    // Bound translators and getLocale() read the updated host language during render.
    if (session?.language(locale)) set({ ...session });
  }, [session, locale]);
  if (!session) return null;
  const { Page, Icon, t } = session;
  const panel = <Page t={t} locale={locale} theme={theme} width={width} scenario={scenario} />;
  if (Icon)
    return (
      <div className="paired">
        <nav aria-label="사이드바">
          <button
            type="button"
            aria-current="page"
            aria-controls="active-main"
            onClick={() => document.getElementById("active-main").focus()}
          >
            <Icon size={18} />
            <span>{row.title}</span>
          </button>
        </nav>
        <main id="active-main" data-dslyx-main="" tabIndex={-1}>
          {panel}
        </main>
      </div>
    );
  if (row.kind === "composer")
    return (
      <section className="composer" aria-label="입력창 우측 미리보기">
        <small id="composer-notice">로컬 미리보기 · 대화는 전송되지 않습니다.</small>
        <div>
          <textarea aria-label="모의 입력창" aria-describedby="composer-notice" placeholder="메시지 입력" rows={2} />
          {panel}
        </div>
      </section>
    );
  return row.kind === "kit" ? <main data-dslyx-main="">{panel}</main> : panel;
}

const views = new Map(
  catalog.map((row) => [
    row.key,
    React.lazy(async () => {
      const module = await loaders[row.source]();
      if (row.source === "persistent") return module;
      return { default: (props) => <Mounted {...props} row={row} module={module} /> };
    }),
  ]),
);
export default function Project(props) {
  const View = views.get(props.surface ?? catalog[0]?.key);
  if (!View)
    return (
      <p role="alert" className="missing">
        {props.surface
          ? "알 수 없는 화면입니다. " + props.surface + " · 미리보기에서 다른 화면을 선택하세요."
          : "등록된 화면이 없습니다. 화면 파일을 추가하고 dslyx generate --write를 실행하세요."}
      </p>
    );
  return <View {...props} />;
}
