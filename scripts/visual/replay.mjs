import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

export function checkReplay(dir, fingerprint, visual) {
  const file = join(dir, "case.json");
  const secret = "synthetic-private-note";
  writeFileSync(join(dir, "inputs.json"), JSON.stringify({ text: secret, choice: "manual", on: true, n: 31 }));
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
