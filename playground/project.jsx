import { editorState, monitorForm, subscribeDiagnostics } from "./diagnostics.mjs";
import { guard } from "./services.mjs";

import React from "react";
import { createEditor, hostForm } from "../src/settings.mjs";
import { common } from "../src/messages.mjs";
import { languageOf, track } from "./lookups.mjs";
import { categories, messages } from "project-definition";
import { mount } from "project-settings";
import { scenarioForm, settingsBase } from "./scenario.mjs";

function ObservedActions({ monitor, diagnostic, children }) {
  const editor = children?.props?.editor;
  React.useLayoutEffect(
    () => {
      if (!DSLYX_REPLAY || !editor) return subscribeDiagnostics(monitor, editor, diagnostic);
      let requests = 0, operations = 0;
      const stop = monitor.start(editor, (event) => {
        if (event.kind === "request") {
          requests = event.request;
          operations++;
        }
      });
      const peer = createEditor({
        form: hostForm(CUSTOM, monitor.form),
        fields: categories.filter(c => !c.repeat).flatMap(c => c.items),
        groups: categories.filter(c => c.repeat),
      });
      window.__dslyxPeer = async ({ field, row, value }) => {
        peer.set(peer.target(field, row), value);
        return peer.getSnapshot().canSave && (await peer.save()) === "applied";
      };
      window.__dslyxReplay = () => {
        const view = editor.getSnapshot();
        return {
          state: editorState(view), revision: view.currentRevision, changes: view.changes.length,
          restores: view.restores?.map(item => item.changed ? null : item.id) ?? [],
          staged: view.changes.map(item => item.id),
          review: view.review?.map(item => item.kind) ?? [],
          orders: Object.fromEntries(categories.filter(c => c.repeat).map(({ id }) =>
            [id, editor.rows(id).map(row => row.key)])),
          requests, operations, values: view.values, overrides: view.overrides,
        };
      };
      return () => {
        delete window.__dslyxPeer;
        peer.dispose();
        delete window.__dslyxReplay;
        stop();
      };
    },
    [monitor, editor, diagnostic],
  );
  return children;
}

// Run the real settings entry inside the sandbox. No host process or user profile is loaded.
function connect(locale, scenario, stress) {
  const base = settingsBase(categories);
  const monitor = monitorForm(scenarioForm(scenario, base));
  const listeners = new Set();
  const cleanup = [];
  let Panel;
  const ctx = guard({
    locale: {
      getLocale: () => ({ active: locale }),
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    configForms: { get: () => monitor.form },
    effect(setup) {
      const dispose = setup();
      if (typeof dispose === "function") cleanup.push(dispose);
    },
    slots: {
      inject(name, setup) {
        if (name === "settings.section") ctx.effect(setup);
      },
      register(slot, view) {
        if (slot.name === "settings.section") {
          if (Panel) throw Error("Expected one settings section");
          const expanded = new WeakSet();
          Panel = function TracedPage({ diagnostic }) {
            const element = view();
            if (!React.isValidElement(element)) return element;
            const { store, actions } = element.props;
            if (DSLYX_TRACE || stress === "long") {
              if (stress === "long" && !expanded.has(store)) {
                const translate = store.t;
                const labels = new Set(
                  categories.flatMap((c) => c.items.map((item) => item.label)),
                );
                store.t = (key, params) => {
                  const text = translate(key, params);
                  return labels.has(key) || key === "common.apply"
                    ? [text, text, text].join(" · ")
                    : text;
                };
                expanded.add(store);
              }
              // Custom renderers close over this same sandbox store.
              store.t = track(
                store.t,
                (key) => languageOf(key, store.getSnapshot().locale, messages, common),
                true,
              );
            }
            if (!actions) return element;
            return React.cloneElement(element, {
              actions: (props) => (
                <ObservedActions monitor={monitor} diagnostic={diagnostic}>
                  {actions(props)}
                </ObservedActions>
              ),
            });
          };
        }
      },
    },
  });
  function dispose() {
    for (const release of cleanup.splice(0).reverse()) release();
  }
  try {
    mount(ctx, React, CUSTOM);
    if (!Panel) throw Error("No settings.section registered by dslyx/settings.mjs");
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    Panel,
    dispose,
    language(next) {
      if (locale === next) return;
      locale = next;
      for (const notify of listeners) notify();
    },
  };
}

export default function Project({ locale, scenario, stress, diagnostic }) {
  const session = React.useMemo(() => connect(locale, scenario, stress), [scenario, stress]);
  React.useLayoutEffect(() => session.language(locale), [locale, session]);
  React.useEffect(() => session.dispose, [session]);
  return <session.Panel diagnostic={diagnostic} />;
}
