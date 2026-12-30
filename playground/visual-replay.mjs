import { isVisible } from "../src/visibility.mjs";
import { join } from "node:path";
import { definition, loadCase } from "../src/replay-case.mjs";
import { replayCase } from "../src/replay.mjs";
import { cellId, orderId } from "../src/rows.mjs";
import { encode } from "./state.mjs";

const actions = new Set(["select", "input", "unset", "cancel", "apply", "retry", "expect", "add", "move", "remove", "peer", "resolve", "restore"]);

// Synthetic values stay in memory. Never put a locator, value or browser error in the report.
export async function prepareReplay(dir, file) {
  const spec = loadCase(file);
  for (const [index, step] of spec.steps.entries()) {
    if (step.action === "add" && step.before)
      throw Error("Step " + (index + 1) + ": unsupported visual replay action add.before. Use dslyx replay instead.");
    if (!actions.has(step.action))
      throw Error("Step " + (index + 1) + ": unsupported visual replay action " + step.action + ". Use dslyx replay instead.");
  }
  if (definition(join(dir, "dslyx/definition.mjs")).fingerprint !== spec.fingerprint)
    throw Error("Visual replay requires the same project definition fingerprint.");
  const expected = [];
  const cli = await replayCase(spec, (state, view, rows) => {
    expected.push({ ...state, ...rows, review: view.review?.map(item => item.kind) ?? [], values: view.values, overrides: view.overrides });
  });
  const state = { example: "custom", locale: "en", width: 760, theme: "light", scenario: spec.scenario };
  return {
    item: { id: "replay", state, hash: "#" + encode(state) },
    run: (page) => compare(page, spec, expected, cli),
  };
}

function fieldId({field, row}, keys) {
  return row ? cellId(field, keys.get(row)) : field;
}
function suffix(id) {
  return "-item-" + id.length + "-" + id;
}
function summary(view, fields, keys = view?.keys) {
  if (!view || !Number.isSafeInteger(view.requests) || !Number.isSafeInteger(view.operations) ||
      !Array.isArray(view.overrides)) return null;
  return {
    requests: view.requests,
    operations: view.operations,
    explicit: fields.map((target) => view.overrides.includes(fieldId(target, keys))),
  };
}

async function compare(page, spec, expected, cli) {
  const fields = [...new Map(spec.steps.filter(s => s.field).map(s => [JSON.stringify([s.field, s.row]), s])).values()];
  const groups = spec.categories.filter(c => c.repeat);
  const keys = new Map();
  const aliases = new Map();
  const watched = new Set(fields.filter(s => !s.row).map(s => s.field));
  const fixed = spec.categories.filter(c => !c.repeat).flatMap(c =>
    c.items.filter(f => watched.has(f.id)).map(({ id, when }) => ({ id, when, category: c.id })),
  );
  let step = 0, actual;
  const report = (code = undefined) => ({
    id: "replay", ok: !code, step,
    cli: summary(expected[step - 1], fields),
    screen: summary(actual, fields, keys),
    ...(code ? { issue: { code, action: spec.steps[step - 1]?.action } } : {}),
  });
  try {
    const iframe = await page.locator("iframe").elementHandle();
    const frame = await iframe.contentFrame();
    await frame.waitForFunction(() => typeof window.__dslyxReplay === "function");
    const panel = frame.locator(".dslyx-page");
    // User IDs may themselves end in a generated tab, panel or row suffix.
    const readPrefix = () => panel.evaluate(root => {
      const section = [...root.children].find(el => el.id.includes("-panel-"));
      return section?.id.split("-panel-")[0] ?? "";
    });
    let prefix = await readPrefix();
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
      let focus;
      const tools = panel.locator("[data-row-key]:visible");
      if (s.action === "peer") {
        const saved = await frame.evaluate(input => window.__dslyxPeer(input), {
          field: s.field, row: keys.get(s.row), value: spec.inputs[s.input],
        });
        if (!saved) return report("peer-not-applied");
      } else if (s.action === "resolve") {
        const reviews = panel.locator(".dslyx-actions fieldset");
        if (await reviews.count() !== s.choices.length) return report("mismatch-review");
        for (const [index, choice] of s.choices.entries()) {
          const radio = reviews.nth(index).getByRole("radio").nth(choice === "keep" ? 0 : 1);
          if (!(await radio.isChecked())) await radio.check();
          if (!(await radio.isChecked())) return report("mismatch-choice");
        }
        await buttons.last().click();
      } else if (s.action === "restore") {
        const index = await frame.evaluate(id => window.__dslyxReplay().restores.indexOf(id), fieldId(s, keys));
        if (index < 0) return report("restore-unavailable");
        const restore = panel.locator(`.dslyx-restores button[data-restore-index="${index}"]`);
        if (await restore.count() !== 1) return report("restore-control-unavailable");
        await restore.click();
      } else if (s.action === "add") {
        await panel.locator("[data-add-group=" + JSON.stringify(s.group) + "]").click();
        const added = (await tools.evaluateAll(nodes => nodes.map(n => n.dataset.rowKey)))
          .filter(k => !aliases.has(k));
        if (added.length !== 1) return report("mismatch-order");
        const alias = "r" + (keys.size + 1);
        keys.set(alias, added[0]);
        aliases.set(added[0], alias);
        focus = alias;
      } else if (s.action === "move" || s.action === "remove") {
        const group = panel.locator("[data-row-key][data-row-group=" + JSON.stringify(s.group) + "]:visible");
        const prior = (await group.evaluateAll(nodes => nodes.map(n => n.dataset.rowKey)))
          .map(key => aliases.get(key));
        const start = prior.indexOf(s.row);
        if (start < 0) return report("mismatch-order");
        const toolbar = group.and(panel.locator("[data-row-key=" + JSON.stringify(keys.get(s.row)) + "]"));
        if (s.action === "remove") {
          await toolbar.locator("button").nth(2).click();
          focus = prior[start + 1] ?? prior[start - 1] ?? null;
        } else {
          const rest = prior.filter(alias => alias !== s.row);
          const end = s.before ? rest.indexOf(s.before) : rest.length;
          if (end < 0) return report("mismatch-order");
          for (let i = start; i !== end; i += Math.sign(end - start)) {
            page.setDefaultTimeout(Math.min(4000, remaining()));
            await toolbar.locator("button").nth(start < end ? 1 : 0).click();
            focus = s.row;
          }
        }
      } else if (s.action === "select") {
        const tabs = panel.getByRole("tab");
        if (await tabs.count())
          await panel.locator('[role=tab][id=' + JSON.stringify(prefix + "-tab-" + s.category) + ']').click();
      } else if (s.action === "input" || s.action === "unset") {
        const targetSuffix = suffix(fieldId(s, keys));
        const row = panel.locator(".dslyx-row[id=" + JSON.stringify(prefix + targetSuffix) + "]");
        if (s.action === "unset") await row.locator(".dslyx-field > button").click();
        else {
          const control = row.locator("input,select");
          const value = spec.inputs[s.input];
          const { type, checked } = await control.evaluate(el => ({ type: el.type, checked: el.checked }));
          if (type === "checkbox") {
            // A successful click can unmount its own control before setChecked rechecks it.
            if (checked !== value) await control.click();
          } else if (type === "select-one") await control.selectOption({ value });
          else await control.fill(String(value));
        }
      } else if (s.action === "cancel") await buttons.first().click();
      else if (s.action === "apply" || s.action === "retry") await buttons.last().click();

      await frame.waitForFunction(() => window.__dslyxReplay().state !== "saving",
        undefined, { timeout: remaining() });
      if (focus !== undefined)
        await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
      // A peer can reveal the first panel after the page has mounted.
      if (!prefix && reference.category !== undefined) prefix = await readPrefix();
      const cells = fixed.map(({ id, category, when }) => ({
        id, source: id, alias: undefined,
        shown: reference.category === category && isVisible(when, reference.values),
      }));
      for (const group of groups) {
        for (const alias of reference.orders[group.id]) {
          for (const field of group.items) {
            const key = reference.keys.get(alias);
            const source = cellId(field.id, key);
            const when = field.when && cellId(field.when, key);
            const shown = reference.category === group.id && isVisible(when, reference.values);
            cells.push({id: cellId(field.id, keys.get(alias)), source, shown, alias});
          }
        }
      }
      actual = await panel.evaluate((root, { ids, prefix }) => {
        const view = window.__dslyxReplay();
        const tabs = root.querySelectorAll('[role="tab"]');
        const selected = root.querySelectorAll('[role="tab"][aria-selected=true]');
        const visible = [...root.children].filter(el =>
          el.id.startsWith(prefix + "-panel-") && el.getClientRects().length && getComputedStyle(el).visibility === "visible");
        const category = visible.length === 1 ? visible[0].id : undefined;
        const aligned = !tabs.length || (selected.length === 1 &&
          selected[0].getAttribute("aria-controls") === category);
        const displayed = ids.map((id) => {
          const rowId = CSS.escape(id);
          const row = root.querySelector(".dslyx-row#" + rowId);
          if (!row || !row.getClientRects().length) return null;
          const control = row.querySelector("#" + rowId + "-control");
          if (!control || !control.getClientRects().length || getComputedStyle(control).visibility !== "visible") return undefined;
          return control.type === "checkbox" ? control.checked : control.value;
        });
        const rows = [...root.querySelectorAll("[data-row-key]")].filter(el => el.getClientRects().length)
          .map(el => [el.dataset.rowGroup, el.dataset.rowKey]);
        const reviews = [...root.querySelectorAll(".dslyx-actions fieldset")]
          .filter(el => el.getClientRects().length && getComputedStyle(el).visibility === "visible")
          .map(el => el.getAttribute("data-review-kind"));
        return { ...view, displayed, category, aligned, rows, reviews,
          focused: document.activeElement?.id, addFocus: document.activeElement?.getAttribute("data-add-group") };
      }, { prefix, ids: cells.map(c => prefix + suffix(c.id)) });
      for (const key of ["requests", "operations", "revision", "state", "changes"])
        if (reference[key] !== actual[key]) return report("mismatch-" + key);
      if (s.action === "restore" && (actual.staged.length !== 1 || actual.staged[0] !== fieldId(s, keys)))
        return report("mismatch-restore");
      if (JSON.stringify(reference.review) !== JSON.stringify(actual.review) ||
          JSON.stringify(reference.review) !== JSON.stringify(actual.reviews))
        return report("mismatch-review");
      if (!actual.aligned || (reference.category === undefined ? actual.category !== undefined :
          actual.category !== prefix + "-panel-" + reference.category))
        return report("mismatch-category");
      if (!Array.isArray(actual.overrides)) return report("screen-error");
      const referenceOverrides = new Set(reference.overrides);
      const screenOverrides = new Set(actual.overrides);
      for (const group of groups) {
        const order = reference.orders[group.id];
        const screen = actual.orders[group.id].map(key => aliases.get(key));
        if (JSON.stringify(order) !== JSON.stringify(screen)) return report("mismatch-order");
        if (referenceOverrides.has(orderId(group)) !== screenOverrides.has(orderId(group)))
          return report("mismatch-ownership");
        if (group.id === reference.category) {
          if (actual.rows.some(([id]) => id !== group.id)) return report("mismatch-group");
          if (JSON.stringify(actual.rows.map(([,key]) => aliases.get(key))) !== JSON.stringify(order))
            return report("mismatch-order");
        }
      }
      if (focus !== undefined) {
        const first = focus && cells.find(c => c.alias === focus && c.shown);
        if (first ? actual.focused !== prefix + suffix(first.id) + "-control" : actual.addFocus !== s.group)
          return report("mismatch-focus");
      }
      for (const [index, {id, source, shown}] of cells.entries()) {
        const value = reference.values[source];
        if (referenceOverrides.has(source) !== screenOverrides.has(id))
          return report("mismatch-ownership");
        if (!Object.is(value, actual.values[id])) return report("mismatch-value");
        if (shown !== (actual.displayed[index] !== null)) return report("mismatch-control");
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
