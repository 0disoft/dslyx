import { join } from "node:path";
import { definition, loadCase } from "../src/replay-case.mjs";
import { replayCase } from "../src/replay.mjs";
import { encode } from "./state.mjs";

const actions = new Set(["select", "input", "unset", "cancel", "apply", "retry", "expect"]);

// Synthetic values stay in memory. Never put a locator, value or browser error in the report.
export async function prepareReplay(dir, file) {
  const spec = loadCase(file);
  for (const [index, step] of spec.steps.entries()) {
    if (!actions.has(step.action) || step.row || step.group || step.review)
      throw Error("Step " + (index + 1) + ": unsupported visual replay action " + step.action);
  }
  if (spec.scenario === "conflict") throw Error("Visual replay does not support conflict review.");
  if (definition(join(dir, "dslyx/definition.mjs")).fingerprint !== spec.fingerprint)
    throw Error("Visual replay requires the same project definition fingerprint.");
  const expected = [];
  const cli = await replayCase(spec, (state, view) => {
    expected.push({ ...state, values: view.values, overrides: view.overrides });
  });
  const state = { example: "custom", locale: "en", width: 760, theme: "light", scenario: spec.scenario };
  return {
    item: { id: "replay", state, hash: "#" + encode(state) },
    run: (page) => compare(page, spec, expected, cli),
  };
}

function summary(view, fields) {
  if (!view || !Number.isSafeInteger(view.requests) || !Number.isSafeInteger(view.operations) ||
      !Array.isArray(view.overrides)) return null;
  return {
    requests: view.requests,
    operations: view.operations,
    explicit: fields.map((id) => view.overrides.includes(id)),
  };
}

async function compare(page, spec, expected, cli) {
  const fields = [...new Set(spec.steps.map((s) => s.field).filter(Boolean))];
  let step = 0, actual;
  const report = (code = undefined) => ({
    id: "replay", ok: !code, step,
    cli: summary(expected[step - 1], fields),
    screen: summary(actual, fields),
    ...(code ? { issue: { code, action: spec.steps[step - 1]?.action } } : {}),
  });
  try {
    const iframe = await page.locator("iframe").elementHandle();
    const frame = await iframe.contentFrame();
    await frame.waitForFunction(() => typeof window.__dslyxReplay === "function");
    const panel = frame.locator(".dslyx-page");
    const buttons = panel.locator(".dslyx-actions > button");
    const deadline = performance.now() + spec.timeout;
    const remaining = () => {
      const ms = Math.ceil(deadline - performance.now());
      if (ms <= 0) throw Error("timeout");
      return ms;
    };
    for (const s of spec.steps) {
      step++;
      actual = undefined;
      const cliFailure = cli.step === step ? "cli-" + cli.reason : undefined;
      if (cliFailure && s.action !== "expect" && cli.reason !== "unexpected-save-result")
        return report(cliFailure);
      const reference = expected[step - 1];
      page.setDefaultTimeout(Math.min(4000, remaining()));
      if (s.action === "select") {
        const tabs = panel.getByRole("tab");
        if (await tabs.count())
          await panel.locator('[role=tab][id$=' + JSON.stringify("-tab-" + s.category) + ']').click();
      } else if (s.action === "input" || s.action === "unset") {
        const suffix = "-item-" + s.field.length + "-" + s.field;
        const row = panel.locator(".dslyx-row[id$=" + JSON.stringify(suffix) + "]");
        if (s.action === "unset") await row.locator(".dslyx-field > button").click();
        else {
          const control = row.locator("input,select");
          const value = spec.inputs[s.input];
          const type = await control.evaluate((el) => el.type);
          if (type === "checkbox") await control.setChecked(value);
          else if (type === "select-one") await control.selectOption({ value });
          else await control.fill(String(value));
        }
      } else if (s.action === "cancel") await buttons.first().click();
      else if (s.action === "apply" || s.action === "retry") await buttons.last().click();

      await frame.waitForFunction(() => window.__dslyxReplay().state !== "saving",
        undefined, { timeout: remaining() });
      actual = await panel.evaluate((root, ids) => {
        const view = window.__dslyxReplay();
        const tabs = root.querySelectorAll('[role="tab"]');
        const selected = root.querySelectorAll('[role="tab"][aria-selected=true]');
        const visible = [...root.children].filter(el =>
          el.id.includes("-panel-") && el.getClientRects().length && getComputedStyle(el).visibility === "visible");
        const category = visible.length === 1 ? visible[0].id : undefined;
        const aligned = !tabs.length || (selected.length === 1 &&
          selected[0].getAttribute("aria-controls") === category);
        const displayed = ids.map((id) => {
          const suffix = CSS.escape("-item-" + id.length + "-" + id);
          const row = root.querySelector('.dslyx-row[id$="' + suffix + '"]');
          if (!row) return null;
          const control = row.querySelector('[id$="' + suffix + '-control"]');
          if (!control) return undefined;
          return control.type === "checkbox" ? control.checked : control.value;
        });
        return { ...view, displayed, category, aligned };
      }, fields);
      for (const key of ["requests", "operations", "revision", "state", "changes"])
        if (reference[key] !== actual[key]) return report("mismatch-" + key);
      if (!actual.aligned || (reference.category === undefined ? actual.category !== undefined :
          !actual.category?.endsWith("-panel-" + reference.category)))
        return report("mismatch-category");
      for (const [index, id] of fields.entries()) {
        const value = reference.values[id];
        if (reference.overrides.includes(id) !== actual.overrides.includes(id))
          return report("mismatch-ownership");
        if (!Object.is(value, actual.values[id])) return report("mismatch-value");
        if (actual.displayed[index] === null && s.field === id && s.action === "input")
          return report("mismatch-control");
        if (actual.displayed[index] !== null &&
            actual.displayed[index] !== (typeof value === "boolean" ? value : String(value ?? "")))
          return report("mismatch-control");
      }
      if (cliFailure) return report(cliFailure);
    }
    return report();
  } catch (error) {
    return report(error.name === "TimeoutError" || error.message === "timeout" ? "timeout" : "screen-error");
  }
}
