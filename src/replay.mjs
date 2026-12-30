import { isDeepStrictEqual } from "node:util";
import { createEditor, hostForm } from "./settings.mjs";
import { digest } from "./ownership.mjs";
import { visibleCategories } from "./pages.mjs";
import { cellId } from "./rows.mjs";
import { loadCase } from "./replay-case.mjs";
import { scenarioForm, settingsBase } from "../playground/scenario.mjs";
import { editorState } from "../playground/diagnostics.mjs";

function requireStep(condition, code) {
  if (!condition) throw new StepError(code);
}
class StepError extends Error {}

export async function replay(file) {
  return replayCase(loadCase(file));
}

export async function replayCase(spec, observe = undefined) {
  const { categories, namespace, fingerprint, steps, scenario, inputs, timeout } = spec;
  const groups = categories.filter((c) => c.repeat);
  const fields = categories.filter((c) => !c.repeat).flatMap((c) => c.items);
  const controller = new AbortController();
  const raw = scenarioForm(scenario, settingsBase(categories), controller.signal);
  const aliases = new Map(),
    keys = new Map();
  let requests = 0,
    operations = 0,
    preferred,
    shown;
  const form = hostForm(namespace, {
    ...raw,
    mutate(ops, revision) {
      controller.signal.throwIfAborted();
      requests++;
      operations += ops.length;
      return raw.mutate(ops, revision);
    },
  });
  const editor = createEditor({ form, fields, groups });
  const peer = createEditor({ form, fields, groups });
  const snapshot = editor.getSnapshot;
  const target = (s, actor = editor) => actor.target(s.field, keys.get(s.row));
  const order = (group) => editor.rows(group).map((row) => aliases.get(row.key));
  const byGroup = new Map(groups.map((group) => [group.id, group]));
  // The add control keeps a visible repeat group selectable even with no visible cells.
  const page = {
    id: "settings",
    label: "Settings",
    categories: categories.map((c) => c.repeat ? { ...c, items: [{ id: "@add:" + c.id, label: c.label }] } : c),
  };
  function visible() {
    return visibleCategories(page, snapshot().values);
  }
  function activeCategory() {
    return shown.find((c) => c.id === preferred) ?? shown[0];
  }
  function state() {
    const view = snapshot();
    return {
      state: editorState(view),
      revision: view.currentRevision,
      changes: view.changes.length,
      category: activeCategory()?.id,
      operations,
      requests,
    };
  }
  function final() {
    const view = snapshot();
    const data = [];
    function capture(field, row) {
      const ref = editor.target(field.id, row);
      const id = editor.locate(ref);
      data.push([field.id, aliases.get(row), editor.read(ref), view.overrides.includes(id)]);
    }
    for (const field of fields) capture(field);
    const orders = Object.create(null);
    for (const group of groups) {
      orders[group.id] = order(group.id);
      for (const { key } of editor.rows(group.id))
        for (const field of group.items) capture(field, key);
    }
    const summary = { ...state(), orders };
    return { ...summary, stateHash: digest(JSON.stringify({ summary, data })) };
  }
  function expect(s) {
    const actual = state();
    for (const key of Object.keys(actual))
      if (s[key] !== undefined) requireStep(s[key] === actual[key], "expected-" + key);
    if (s.review)
      requireStep(
        isDeepStrictEqual(s.review, snapshot().review?.map((item) => item.kind) ?? []),
        "expected-review",
      );
    if (s.order) requireStep(isDeepStrictEqual(s.order, order(s.group)), "expected-order");
    if (s.field) {
      const ref = target(s);
      if (s.value !== undefined)
        requireStep(Object.is(editor.read(ref), inputs[s.value]), "expected-value");
      if (s.explicit !== undefined)
        requireStep(
          snapshot().overrides.includes(editor.locate(ref)) === s.explicit,
          "expected-ownership",
        );
    }
  }
  async function perform(s) {
    const view = snapshot();
    if (s.action === "expect") return expect(s);
    if (s.action === "select") {
      requireStep(
        shown.some((c) => c.id === s.category),
        "hidden-category",
      );
      if (shown.length > 1) preferred = s.category;
      return;
    }
    if (["input", "unset", "add", "move", "remove"].includes(s.action)) {
      requireStep(view.writable && !view.conflict, "editing-blocked");
      const category = activeCategory();
      requireStep(category, "inactive-target");
      if (s.group) requireStep(s.group === category.id, "inactive-target");
      else {
        const id = editor.locate(target(s));
        const group = byGroup.get(category.id);
        if (group) {
          const key = keys.get(s.row);
          const field = group.items.find((item) => item.id === s.field);
          requireStep(field && editor.rows(group.id).some((row) => row.key === key), "inactive-target");
          if (field.when) {
            const cell = { ...field, id, when: cellId(field.when, key) };
            const scoped = { ...page, categories: [{ ...group, items: [cell] }] };
            requireStep(visibleCategories(scoped, view.values).length, "inactive-target");
          }
        } else {
          requireStep(category.items.some((f) => f.id === id), "inactive-target");
        }
      }
    }
    switch (s.action) {
      case "input":
        editor.set(target(s), inputs[s.input]);
        break;
      case "unset":
        editor.unset(target(s));
        break;
      case "add": {
        const key = editor.addRow(s.group, keys.get(s.before));
        const alias = "r" + (aliases.size + 1);
        aliases.set(key, alias);
        keys.set(alias, key);
        break;
      }
      case "move":
        editor.moveRow(s.group, keys.get(s.row), keys.get(s.before));
        break;
      case "remove":
        editor.removeRow(s.group, keys.get(s.row));
        break;
      case "cancel":
        editor.discard();
        break;
      case "peer":
        peer.set(target(s, peer), inputs[s.input]);
        requireStep(
          peer.getSnapshot().canSave && (await peer.save()) === "applied",
          "peer-not-applied",
        );
        break;
      case "apply":
      case "retry": {
        requireStep(view.canSave, "save-blocked");
        if (s.action === "retry")
          requireStep(view.failure?.code === "refused", "retry-without-refusal");
        const outcome = await editor.save();
        requireStep(outcome === (s.result ?? "applied"), "unexpected-save-result");
        break;
      }
      case "restore":
        requireStep(editor.stageRestore(view, editor.locate(target(s))), "restore-unavailable");
        break;
      case "resolve":
        requireStep(
          view.review &&
            s.choices.length === view.review.length &&
            editor.resolveReview(
              view,
              view.review.map((item, i) => ({ item, action: s.choices[i] })),
            ),
          "invalid-review",
        );
        break;
      default:
        throw new StepError("unknown-action");
    }
    shown = visible();
  }
  function notify() {
    observe?.(state(), snapshot(), {
      keys: new Map(keys),
      orders: Object.fromEntries(groups.map(({id}) => [id, order(id)])),
    });
  }
  const start = performance.now();
  const timer = setTimeout(() => controller.abort(), timeout);
  const report = { format: 1, fingerprint, surface: "settings", scenario };
  try {
    shown = visible();
    for (const [i, s] of steps.entries()) {
      const expired = () => controller.signal.aborted || performance.now() - start >= timeout;
      try {
        requireStep(!expired(), "timeout");
        await perform(s);
        requireStep(!expired(), "timeout");
      } catch (error) {
        const reason = expired()
          ? "timeout"
          : error instanceof StepError
            ? error.message
            : "action-rejected";
        notify();
        return { ...report, status: "failed", step: i + 1, action: s.action, reason, ...state() };
      }
      notify();
    }
    return { ...report, status: "passed", steps: steps.length, ...final() };
  } finally {
    clearTimeout(timer);
    controller.abort();
    peer.dispose();
    editor.dispose();
  }
}
