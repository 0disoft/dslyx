import { projection } from "./projection.mjs";
import React from "react";
import { createRoot } from "react-dom/client";
import { persistent } from "../../src/starter.mjs";
import { groups } from "./profile-form.mjs";
import { session } from "./replay-model.mjs";

async function start() {
  const model = await session();
  let editor;
  const cache = projection(window.partial, groups);
  model.form.subscribe(cache.invalidate);
  const ctx = {
    configForms: { get: () => model.form },
    locale: { getLocale: () => ({ active: "en" }), subscribe: () => () => {} },
    effect: (fn) => fn(),
    slots: {
      inject(name, fn) {
        if (name === "settings.section") fn();
      },
      register(slot, view) {
        function Panel() {
          const element = view();
          editor = element.props.actions({}).props.editor;
          return React.cloneElement(element, cache.wrap(element.props, editor));
        }
        createRoot(document.body.appendChild(document.createElement("main"))).render(
          React.createElement(Panel),
        );
      },
    },
  };
  persistent(ctx, React, "pilot", groups, {
    en: {
      "pilot.a": "First",
      "pilot.b": "Second",
      "pilot.alimit": "First limit",
      "pilot.blimit": "Second limit",
    },
  });
  window.pilot = {
    ready: () => !!editor && !editor.getSnapshot().pending,
    remove: model.remove,
    bind(id) {
      const rows = document.querySelectorAll('[data-row-group="' + id + '"]');
      model.bind(id, rows[rows.length - 1].dataset.rowKey);
    },
    read() {
      const tabs = [...document.querySelectorAll("[role=tab]")];
      const selected = tabs.filter((tab) => tab.ariaSelected === "true");
      const panels = [...document.querySelectorAll("[role=tabpanel]")].filter((el) =>
        el.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
      );
      if (
        selected.length !== 1 ||
        panels.length !== 1 ||
        selected[0].getAttribute("aria-controls") !== panels[0].id
      )
        return { issue: "panel" };
      const id = groups[tabs.indexOf(selected[0])].id;
      if (
        !panels[0].id.endsWith("-panel-" + id) ||
        panels[0].getAttribute("aria-labelledby") !== selected[0].id
      )
        return { issue: "panel" };
      const state = model.capture(editor, id);
      const rows = [...panels[0].querySelectorAll("[data-row-key]")];
      const fields = [...panels[0].querySelectorAll("input[type=number]")];
      if (
        rows.some(
          (row, i) =>
            row.dataset.rowGroup !== id ||
            row.closest(".dslyx-row").nextElementSibling?.querySelector("input[type=number]") !==
              fields[i],
        )
      )
        return { issue: "binding" };
      return {
        ...state,
        order: rows.map((el) => model.alias(id, el.dataset.rowKey)),
        values: fields.map((el) => el.value),
        choices: [...document.querySelectorAll("fieldset")].map((el) =>
          [...el.querySelectorAll("input[type=radio]")].findIndex((r) => r.checked),
        ),
      };
    },
  };
}
start();
