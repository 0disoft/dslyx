import React from "react";
import { createRoot } from "react-dom/client";
import { persistent } from "../../src/starter.mjs";
import { scenarioForm } from "../../playground/scenario.mjs";
import { profileForm, makeGroups } from "./profile-form.mjs";
import { projection } from "./projection.mjs";
const parents = Array.from({ length: 100 }, (_, i) => "p" + i);
const groups = makeGroups(parents);
const order = Array.from({ length: 50 }, (_, i) => "r" + i);
const raw = scenarioForm("normal", { profiles: {} });
const profiles = Object.fromEntries(
  parents.map((id) => [
    id,
    {
      generation: id,
      order: [...order],
      rules: Object.fromEntries(order.map((k) => [k, { limit: 10 }])),
    },
  ]),
);
raw.mutate([{ op: "set", path: ["profiles"], value: profiles }], 1);
const events = [];
new PerformanceObserver((list) => {
  for (const entry of list.getEntries())
    if (entry.name === "keydown") events.push([entry.startTime, entry.duration]);
}).observe({ type: "event", durationThreshold: 16 });
window.events = events;
let editor, Panel, paint, write;
const form = profileForm(
  {
    ...raw,
    mutate(ops, rev) {
      write = ops;
      return raw.mutate(ops, rev);
    },
  },
  [],
  parents,
);
let siblings = 0;
const cache = projection(window.partial, groups, (id) => {
  if (id !== "p0") siblings++;
});
raw.subscribe(cache.invalidate);
const ctx = {
  locale: { getLocale: () => ({ active: "en" }), subscribe: () => () => {} },
  effect: (setup) => setup(),
  configForms: { get: () => form },
  slots: {
    inject: (_, fn) => fn(),
    register(_, view) {
      Panel = () => {
        const element = view();
        editor = element.props.actions({}).props.editor;
        return React.cloneElement(element, cache.wrap(element.props, editor));
      };
    },
  },
};
persistent(ctx, React, "pilot", groups, {});
createRoot(document.querySelector("main")).render(React.createElement(Panel));
const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const check = (ok) => {
  if (!ok) throw Error("parity");
};
const first = () => document.querySelector("input[type=number]");
document.addEventListener(
  "input",
  (e) => {
    if (e.isTrusted) {
      const start = performance.now();
      paint = frame().then(() => performance.now() - start);
    }
  },
  true,
);
window.prepare = async () => {
  await frame();
  first().focus();
  first().select();
  paint = write = undefined;
  siblings = 0;
  return performance.now();
};
window.complete = async (i) => {
  const input = await paint;
  const value = i % 2 ? 7 : 8,
    peer = i % 2 ? 31 : 32;
  const path = ["profiles", "p0", "rules", "r0", "limit"];
  const other = siblings;
  check(
    input &&
      first().value === String(value) &&
      editor.getSnapshot().canSave &&
      document.querySelector(".dslyx-change"),
  );
  const start = performance.now();
  await raw.mutate([{ op: "set", path, value: peer }], raw.getSnapshot().revision);
  await frame();
  const conflict = performance.now() - start;
  check(siblings - other >= 99);
  const state = editor.getSnapshot();
  check(
    state.review.length === 1 &&
      state.review[0].required &&
      state.review[0].latest.value === peer &&
      document.querySelector("fieldset"),
  );
  check(editor.resolveReview(state, [{ item: state.review[0], action: "keep" }]));
  check((await editor.save()) === "applied");
  await frame();
  const view = editor.getSnapshot();
  check(
    write.length === 1 &&
      write[0].op === "set" &&
      write[0].value === value &&
      write[0].path.join("/") === path.join("/") &&
      view.restores.length === 1 &&
      view.changes.length === 0,
  );
  profiles.p0.rules.r0.limit = value;
  check(JSON.stringify(raw.getSnapshot().user.profiles) === JSON.stringify(profiles));
  return { input, conflict, siblings: other };
};
