import { definition as readDefinition } from "../../src/replay-case.mjs";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

export function checkReplay(dir, fingerprint, visual) {
  const file = join(dir, "case.json");
  const secret = "synthetic-private-note";
  writeFileSync(join(dir, "inputs.json"), JSON.stringify({ text: secret, choice: "manual", on: true, off: false, n: 31 }));
  const save = { action: "apply" };
  const input = (field, input) => ({ action: "input", field, input });
  const advanced = { action: "select", category: "advanced" };
  const toggle = input("enabled", "on");
  const cases = [
    ["save", [advanced, input("note", "text"), save], "note", "text", true, 1],
    ["inherit", [toggle, save, { action: "unset", field: "enabled" }, save], "enabled", null, false, 2],
    ["retry", [toggle, { ...save, result: "refused" }, { action: "expect", state: "failed", requests: 1 },
      { action: "retry" }], "enabled", "on", true, 2],
    ["choice", [input("mode", "choice"), save], "mode", "choice", true, 1],
    ["cancel", [advanced, input("limit", "n"), { action: "cancel" }], "limit", null, false, 0],
  ];
  for (const [name, steps, field, value, explicit, requests] of cases) {
    writeFileSync(file, JSON.stringify({
      format: 1, definition: "dslyx/definition.mjs", fingerprint, surface: "settings",
      scenario: name === "retry" ? "error" : "normal", fixture: "inputs.json",
      steps: [...steps, { action: "expect", state: "ready", operations: requests, requests,
        field, explicit, ...(value ? { value } : {}) }],
    }));
    const report = visual(0, "--replay", file);
    assert.equal(report.cases.length, 1);
    const [row] = report.cases;
    assert.equal(row.step, steps.length + 1);
    assert.deepEqual(row.cli, { requests, operations: requests, explicit: [explicit] });
    assert.deepEqual(row.screen, row.cli);
    assert.ok(!JSON.stringify(report).includes(secret));
    assert.equal("hash" in row, false);
    console.log("Visual replay passed", name);
  }

  checkRows(dir, visual);

  const definition = join(dir, "dslyx/definition.mjs");
  const source = readFileSync(definition, "utf8");
  const priorCase = readFileSync(file, "utf8");
  try {
    writeFileSync(definition, source
      .replace('id: "general"', 'id: "prefix-tab-advanced"')
      .replace('id: "enabled"', 'id: "prefix-item-5-limit"'));
    const collision = readDefinition(definition).fingerprint;
    assert.notEqual(collision, fingerprint);
    const spec = JSON.parse(priorCase);
    writeFileSync(file, JSON.stringify({
      ...spec, fingerprint: collision,
      steps: [advanced, input("limit", "n"), save,
        { action: "expect", field: "limit", value: "n", explicit: true, state: "ready", operations: 1 }],
    }));
    const [result] = visual(0, "--replay", file).cases;
    assert.equal(result.step, 4);
    assert.deepEqual(result.screen, { requests: 1, operations: 1, explicit: [true] });
    assert.deepEqual(result.screen, result.cli);

    writeFileSync(definition, source
      .replace('id: "general"', 'id: "general", when: { key: "enabled" }')
      .replace('id: "advanced"', 'id: "advanced", when: { key: "enabled" }'));
    const conditional = readDefinition(definition).fingerprint;
    assert.notEqual(conditional, fingerprint);
    writeFileSync(file, JSON.stringify({
      ...spec, fingerprint: conditional,
      steps: [
        { action: "expect", state: "ready", operations: 0 },
        { action: "peer", field: "enabled", input: "on" },
        advanced, input("limit", "n"), save,
        { action: "expect", category: "advanced", field: "limit", value: "n",
          explicit: true, state: "ready", operations: 2 },
      ],
    }));
    const [revealed] = visual(0, "--replay", file).cases;
    assert.equal(revealed.step, 6);
    assert.deepEqual(revealed.screen, { requests: 2, operations: 2, explicit: [true, true] });
    assert.deepEqual(revealed.screen, revealed.cli);

    writeFileSync(file, JSON.stringify({
      ...spec, fingerprint: conditional,
      steps: [
        { action: "peer", field: "enabled", input: "on" },
        input("enabled", "off"),
        { action: "expect", field: "enabled", value: "off", state: "draft", changes: 1, operations: 1 },
      ],
    }));
    const [collapsed] = visual(0, "--replay", file).cases;
    assert.equal(collapsed.step, 3);
    assert.deepEqual(collapsed.screen, { requests: 1, operations: 1, explicit: [true] });
    assert.deepEqual(collapsed.screen, collapsed.cli);
  } finally {
    writeFileSync(definition, source);
    writeFileSync(file, priorCase);
  }

  // Preserve the editor state, but display an incorrect draft in the real number input.
  const entry = join(dir, "dslyx/settings.mjs");
  const original = readFileSync(entry, "utf8");
  try {
    writeFileSync(entry, original + `
document.addEventListener("click", e => {
  const tab = e.target.closest('[role="tab"]');
  if (tab) queueMicrotask(() => {
    document.getElementById(tab.getAttribute("aria-controls")).hidden = true;
  });
});`);
    const hidden = visual(1, "--replay", file);
    assert.equal(hidden.cases[0].step, 1);
    assert.equal(hidden.cases[0].issue.code, "mismatch-category");
    writeFileSync(entry, original + `
const style = document.createElement("style");
style.textContent = '.dslyx-row[id$="-item-5-limit"] { display: none !important }';
document.head.append(style);`);
    writeFileSync(file, JSON.stringify({
      ...JSON.parse(priorCase),
      steps: [advanced, { action: "expect", field: "limit", explicit: false, state: "ready", operations: 0 }],
    }));
    const missing = visual(1, "--replay", file);
    assert.equal(missing.cases[0].step, 1);
    assert.equal(missing.cases[0].issue.code, "mismatch-control");
    writeFileSync(file, priorCase);
    writeFileSync(entry, original + `
document.addEventListener("input", e => {
  if (e.target.type === "number") queueMicrotask(() => { e.target.value = "99"; });
});`);
    const report = visual(1, "--replay", file, "--out", dir);
    assert.equal(report.cases[0].step, 2);
    assert.equal(report.cases[0].issue.code, "mismatch-control");
    assert.deepEqual(readdirSync(report.output), ["report.json"]);
    assert.deepEqual(JSON.parse(readFileSync(join(report.output, "report.json"), "utf8")), report);
    writeFileSync(entry, original);
    const wrong = JSON.parse(readFileSync(file, "utf8"));
    wrong.steps = [advanced, input("note", "text"),
      { action: "expect", state: "ready", operations: 0 }];
    writeFileSync(file, JSON.stringify(wrong));
    const failure = visual(1, "--replay", file);
    assert.equal(failure.cases[0].step, 3);
    assert.equal(failure.cases[0].issue.code, "cli-expected-state");
    assert.deepEqual(failure.cases[0].cli, failure.cases[0].screen);
    assert.ok(!JSON.stringify(failure).includes(secret));
  } finally {
    writeFileSync(entry, original);
  }
}

function checkRows(dir, visual) {
  const definition = join(dir, "dslyx/definition.mjs");
  const entry = join(dir, "dslyx/settings.mjs");
  const original = readFileSync(definition, "utf8");
  const settings = readFileSync(entry, "utf8");
  const source = new URL("../../docs/replay/", import.meta.url);
  const run = (status, name, ...args) => {
    const report = visual(status, "--replay", resolve("docs/replay", name), ...args);
    assert.doesNotMatch(JSON.stringify(report), /r-[\da-f]{8}-/);
    return report;
  };
  try {
    writeFileSync(definition, readFileSync(new URL("definition.mjs", source), "utf8") +
      "\nexport const messages = { en: {} };\n");
    for (const [name, step, requests, operations, explicit] of [
      ["04-conflict.json", 6, 2, 2, [true]],
      ["05-peer.json", 7, 2, 2, [true]],
      ["07-restore.json", 8, 2, 3, [false, true]],
      ["08-move-edit.json", 8, 2, 5, [true]],
      ["09-remove.json", 7, 2, 5, []],
      ["10-empty.json", 5, 0, 0, []],
    ]) {
      const [row] = run(0, name).cases;
      assert.equal(row.step, step);
      assert.deepEqual(row.cli, { requests, operations, explicit });
      assert.deepEqual(row.screen, row.cli);
      console.log("Visual replay passed", name);
    }
    // Run the same real UI against the generated vendor with no custom renderer.
    writeFileSync(entry, `
import { persistent } from "./vendor/settings.mjs";
import { categories, messages } from "./definition.mjs";
export function mount(ctx, React, id) {
  persistent(ctx, React, id, categories, messages, undefined, id, { experimentalRows: true });
}`);
    for (const name of ["05-peer.json", "08-move-edit.json", "09-remove.json", "10-empty.json"]) {
      const [row] = run(0, name).cases;
      assert.deepEqual(row.screen, row.cli);
      console.log("Projected replay passed", name);
    }
    // Emit a real duplicate subscription notification after selecting "Use latest".
    const echoed = settings.replace("  persistent(", `
  const form = ctx.configForms.get(namespace);
  const subscribe = form.subscribe;
  form.subscribe = notify => {
    const unsubscribe = subscribe(notify);
    document.addEventListener("change", event => {
      if (event.target.type === "radio") queueMicrotask(notify);
    });
    return unsubscribe;
  };
  persistent(`);
    assert.notEqual(echoed, settings);
    writeFileSync(entry, echoed);
    const [echo] = run(0, "05-peer.json").cases;
    assert.equal(echo.step, 7);
    assert.deepEqual(echo.screen, { requests: 2, operations: 2, explicit: [true] });
    writeFileSync(entry, settings + `
new MutationObserver(() => {
  for (const button of document.querySelectorAll("[data-restore-index]"))
    button.removeAttribute("data-restore-index");
}).observe(document, {childList:true, subtree:true});`);
    const [missing] = run(1, "07-restore.json").cases;
    assert.equal(missing.step, 4);
    assert.equal(missing.issue.code, "restore-control-unavailable");
    writeFileSync(entry, settings);
    // Two downward clicks, then delete through the last row and refocus Add.
    const group = "rules";
    const multi = JSON.parse(readFileSync(new URL("08-move-edit.json", source), "utf8"));
    multi.definition = "dslyx/definition.mjs";
    multi.fixture = "row-inputs.json";
    multi.steps = [
      ...multi.steps.slice(0, 3),
      { action: "add", group },
      { action: "move", group, row: "r1" },
      { action: "expect", group, order: ["r2", "r3", "r1"] },
      { action: "input", row: "r3", field: "score", input: "score" },
      { action: "apply" },
      { action: "expect", field: "score", row: "r3", value: "score", explicit: true },
      ...["r1", "r2", "r3"].map(row => ({ action: "remove", row, group })),
      { action: "expect", group, order: [], state: "draft", operations: 5 },
    ];
    writeFileSync(join(dir, multi.fixture), JSON.stringify({ score: 7 }));
    const path = join(dir, "row-case.json");
    writeFileSync(path, JSON.stringify(multi));
    const [last] = visual(0, "--replay", path).cases;
    assert.equal(last.step, multi.steps.length);
    assert.deepEqual(last.screen, last.cli);
    for (const [code, step, mutation] of [
      ["mismatch-group", 2, 'rows[0].dataset.rowGroup = "wrong"'],
      ["mismatch-order", 3, "if (rows.length === 2) rows[0].closest('.dslyx-row').before(rows[1].closest('.dslyx-row'))"],
      ["mismatch-focus", 2, "document.activeElement.blur()"],
    ]) {
      writeFileSync(entry, settings + `
document.addEventListener("click", event => {
  if (!event.target.closest("[data-add-group]")) return;
  requestAnimationFrame(() => {
    const rows = document.querySelectorAll("[data-row-key]");
    ${mutation};
  });
});`);
      const report = run(1, "08-move-edit.json", "--out", dir);
      assert.equal(report.cases[0].step, step);
      assert.equal(report.cases[0].issue.code, code);
      assert.deepEqual(readdirSync(report.output), ["report.json"]);
    }
    writeFileSync(entry, settings);
    const categories = ["a", "b"].map(id => ({
      id, label: id, repeat: { rows: id + "Data", order: id + "Order" },
      items: [{ type: "number", id: id + "Val", label: "Num", default: 1,
        binding: { key: id + "Amount", path: ["amount"] } }],
    }));
    writeFileSync(definition, `export const categories = ${JSON.stringify(categories)};
export const messages = { en: {} };`);
    multi.fingerprint = readDefinition(definition).fingerprint;
    multi.steps = [
      { action: "add", group: "a" }, { action: "add", group: "a" },
      { action: "select", category: "b" }, { action: "add", group: "b" },
      { action: "apply" }, { action: "select", category: "a" },
      { action: "move", group: "a", row: "r1" }, { action: "apply" },
      { action: "expect", group: "a", order: ["r2", "r1"], operations: 6 },
      { action: "remove", group: "a", row: "r1" },
      { action: "remove", group: "a", row: "r2" },
      { action: "expect", group: "a", order: [] },
      { action: "select", category: "b" },
      { action: "expect", group: "b", order: ["r3"], state: "draft", operations: 6 },
    ];
    writeFileSync(path, JSON.stringify(multi));
    const [groups] = visual(0, "--replay", path).cases;
    assert.equal(groups.step, multi.steps.length);
    assert.deepEqual(groups.screen, groups.cli);

    // With no visible cells, focus must fall back to Add, not the next row's toolbar.
    const hidden = {
      id: "flag", label: "Flag", type: "toggle", default: false,
      binding: { key: "flag", path: ["flag"] }, when: { key: "flag" },
    };
    writeFileSync(definition, `export const categories = ${JSON.stringify([{ ...categories[0], items: [hidden] }])};
export const messages = { en: {} };`);
    multi.fingerprint = readDefinition(definition).fingerprint;
    multi.steps = [
      { action: "add", group: "a" }, { action: "add", group: "a" },
      { action: "move", group: "a", row: "r2", before: "r1" },
      { action: "expect", group: "a", order: ["r2", "r1"], state: "draft", operations: 0 },
    ];
    writeFileSync(path, JSON.stringify(multi));
    const [emptyRow] = visual(0, "--replay", path).cases;
    assert.equal(emptyRow.step, multi.steps.length);
    assert.deepEqual(emptyRow.screen, emptyRow.cli);
  } finally {
    writeFileSync(definition, original);
    writeFileSync(entry, settings);
  }
}
