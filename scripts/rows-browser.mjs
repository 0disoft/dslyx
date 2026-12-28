import React from "react";
import { createRoot } from "react-dom/client";
import { persistent } from "runtime";
import { scenarioForm } from "sample";

const keys = Array.from({ length: window.size }, (_, i) => "r" + i);
const base = {
  order: keys,
  rows: Object.fromEntries(keys.map((key) => [key, { enabled: true, amount: 10 }])),
};
const raw = scenarioForm("normal", { rows: {}, order: [] });
raw.mutate(
  Object.entries(base).map(([key, value]) => ({ op: "set", path: [key], value })),
  1,
);
let editor, Panel, lastWrite, hostStart, hostMs;
raw.subscribe(() => {
  hostStart = performance.now();
});
const form = {
  ...raw,
  mutate(ops, revision) {
    lastWrite = ops;
    return raw.mutate(ops, revision);
  },
};
const ctx = {
  locale: { getLocale: () => ({ active: "en" }), subscribe: () => () => {} },
  effect: (setup) => setup(),
  configForms: { get: () => form },
  slots: {
    inject: (name, setup) => setup(),
    register: (slot, view) => {
      Panel = () => {
        const page = view();
        editor = page.props.actions({}).props.editor;
        return page;
      };
    },
  },
};
const group = {
  id: "rules",
  label: "Rules",
  repeat: { rows: "rows", order: "order" },
  restorable: true,
  items: [
    {
      id: "enabled",
      label: "Enabled",
      type: "toggle",
      default: true,
      binding: { key: "enabled", path: ["enabled"] },
    },
    {
      id: "amount",
      label: "Amount",
      type: "number",
      default: 10,
      min: 1,
      max: 99,
      restorable: true,
      when: { key: "enabled" },
      binding: { key: "amount", path: ["amount"] },
    },
  ],
};
persistent(ctx, React, "bench", [group], {}, () => undefined);
raw.subscribe(() => {
  hostMs = performance.now() - hostStart;
});
createRoot(document.querySelector("main")).render(React.createElement(Panel));
const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
function check(ok, stage) {
  if (!ok) throw Error("Row benchmark mismatch at " + stage);
}
const timing = [];
const observer = new PerformanceObserver((list) => {
  for (const e of list.getEntries())
    if (e.name === "keydown") timing.push([e.startTime, e.duration]);
});
observer.observe({ type: "event", durationThreshold: 16 });
let inputTime, paint;
document.addEventListener(
  "input",
  (e) => {
    if (e.isTrusted) {
      inputTime = performance.now();
      paint = frame().then(() => performance.now() - inputTime);
    }
  },
  true,
);
const first = () => document.querySelector('input[type="number"]');
window.prepare = async () => {
  await frame();
  first().focus();
  first().select();
  paint = undefined;
  return performance.now();
};
window.complete = async (i) => {
  check(paint, "trusted input");
  const input = await paint;
  const value = i % 2 ? 7 : 8,
    peer = i % 2 ? 31 : 32;
  const target = editor.target("amount", "r0"),
    id = editor.locate(target);
  const path = ["rows", "r0", "amount"];
  const state = () => editor.getSnapshot();
  check(
    editor.read(target) === value && state().canSave && document.querySelector(".dslyx-change"),
    "input",
  );
  let start = performance.now();
  await raw.mutate([{ op: "set", path, value: peer }], raw.getSnapshot().revision);
  const host = hostMs;
  await frame();
  const conflict = performance.now() - start;
  const review = state();
  check(
    review.conflict &&
      review.review.length === 1 &&
      review.review[0].required &&
      review.review[0].latest.value === peer &&
      document.querySelector('[role="alert"]'),
    "conflict",
  );
  check(editor.resolveReview(review, [{ item: review.review[0], action: "keep" }]), "review");
  check((await editor.save()) === "applied", "save");
  await frame();
  check(
    lastWrite.length === 1 &&
      lastWrite[0].op === "set" &&
      lastWrite[0].value === value &&
      lastWrite[0].path.join("/") === path.join("/") &&
      state().restores.length === 1 &&
      !state().restores[0].changed,
    "write",
  );
  start = performance.now();
  check(editor.stageRestore(state(), id), "restore");
  await frame();
  const restore = performance.now() - start;
  check(
    editor.read(target) === peer &&
      first().value === String(peer) &&
      state().overrides.includes(id) &&
      !state().changes[0].inherit,
    "inverse",
  );
  start = performance.now();
  editor.moveRow("rules", "r1", "r0");
  await frame();
  const move = performance.now() - start;
  check(
    document.querySelector("[data-row-key]").dataset.rowKey === "r1" &&
      editor.read(target) === peer &&
      state().restores[0].changed === false &&
      !Object.keys(state().errors).length,
    "move",
  );
  editor.discard();
  await frame();
  check(first().value === String(value) && state().changes.length === 0, "discard");
  return { input, move, conflict, restore, host };
};
window.eventTimes = () => timing;
window.checkEdges = async () => {
  const amount = editor.target("amount", "r0"),
    enabled = editor.target("enabled", "r0");
  const id = editor.locate(amount);
  editor.set(amount, 101);
  check(
    editor.getSnapshot().errors[id] === "range" && (await editor.save()) === "refused",
    "range",
  );
  editor.set(enabled, false);
  await frame();
  check(document.querySelectorAll('input[type="number"]').length === keys.length - 1, "condition");
  editor.discard();
  editor.unset(amount);
  check(
    (await editor.save()) === "applied" &&
      lastWrite.length === 1 &&
      lastWrite[0].op === "unset" &&
      !editor.getSnapshot().overrides.includes(id) &&
      editor.read(amount) === 10,
    "inherit",
  );
  await frame();
};
