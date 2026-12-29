import { isDeepStrictEqual as equal } from "node:util";
import { identity } from "./bindings.mjs";
import { readSchema } from "./schema-source.mjs";

function index(schema) {
  const targets = new Map(),
    ids = new Map();
  for (const category of schema.categories)
    for (const field of category.items) {
      const row = { field, category };
      targets.set(identity(field.binding), row);
      ids.set(field.id, row);
    }
  return { targets, ids };
}
function address({ field, category }) {
  const { key, path, row } = field.binding;
  return {
    id: field.id,
    key,
    path,
    ...(row !== undefined ? { row } : {}),
    ...(category.repeat ? { repeat: category.repeat } : {}),
  };
}
function limits(f) {
  const min = f.min ?? -Infinity,
    max = f.max ?? Infinity;
  return f.integer ? [Math.ceil(min), Math.floor(max)] : [min, max];
}
function admitsFraction(lo, hi) {
  if (lo === hi) return !Number.isInteger(lo);
  // Binary64 spacing reaches one at magnitude 2^52.
  return lo < 2 ** 52 && hi > -(2 ** 52);
}
function constraints(a, b, emit) {
  if (a.type !== b.type) {
    emit("high", "type-changed", { from: a.type, to: b.type });
    return;
  }
  if (a.type === "select") {
    const oldSet = new Set(a.options.map((o) => o.value)),
      newSet = new Set(b.options.map((o) => o.value));
    const removed = [...oldSet].filter((v) => !newSet.has(v));
    const added = [...newSet].filter((v) => !oldSet.has(v));
    if (removed.length) emit("high", "options-removed", { removed });
    if (added.length) emit("compatible", "options-added", { added });
    if (!removed.length && !added.length && !equal(a.options, b.options))
      emit("display", "option-presentation");
  }
  if (a.type === "number") {
    const [lo, hi] = limits(a),
      [nextLo, nextHi] = limits(b);
    const losesDecimals = !a.integer && b.integer && admitsFraction(lo, hi);
    const gainsDecimals = a.integer && !b.integer && admitsFraction(nextLo, nextHi);
    const bounds = (f) => ({ min: f.min, max: f.max, integer: !!f.integer });
    const detail = { from: bounds(a), to: bounds(b) };
    if (nextLo > lo || nextHi < hi || losesDecimals) emit("high", "range-narrowed", detail);
    else if (nextLo < lo || nextHi > hi || gainsDecimals)
      emit("compatible", "range-widened", detail);
  }
  if (a.type === "text") {
    const max = a.maxLength ?? Infinity,
      next = b.maxLength ?? Infinity;
    if (max !== next)
      emit(next < max ? "high" : "compatible", next < max ? "length-narrowed" : "length-widened", {
        from: a.maxLength ?? null,
        to: b.maxLength ?? null,
      });
    if (!!a.required !== !!b.required)
      emit(b.required ? "high" : "compatible", b.required ? "text-required" : "text-optional");
  }
}
export function schemaDiff(before, after) {
  return compareSchemas(readSchema(before), readSchema(after));
}

export function compareSchemas(old, next) {
  const review = [
    ...old.review.map((r) => ({ ...r, side: "old" })),
    ...next.review.map((r) => ({ ...r, side: "new" })),
  ];
  const changes = [];
  const add = (risk, code, detail = {}) => changes.push({ risk, code, ...detail });
  if (old.namespace && next.namespace && old.namespace !== next.namespace)
    add("high", "namespace-changed", { from: old.namespace, to: next.namespace });
  else if (!!old.namespace !== !!next.namespace)
    review.push({
      code: "namespace-incomplete",
      file: old.namespace ? next.file : old.file,
      side: old.namespace ? "new" : "old",
    });
  if (
    old.formId &&
    next.formId &&
    old.formId !== next.formId &&
    (old.formId !== old.namespace || next.formId !== next.namespace)
  )
    add("high", "form-id-changed", { from: old.formId, to: next.formId });
  const left = index(old),
    right = index(next);
  const matched = new Set();
  const groups = new Set();
  for (const [token, previous] of left.targets) {
    // Exact target identity takes precedence over the screen ID. Never infer a rename from spelling.
    const byId = right.ids.get(previous.field.id);
    const current =
      right.targets.get(token) ??
      (byId && !left.targets.has(identity(byId.field.binding)) ? byId : null);
    if (!current) {
      if (!next.partial) add("high", "field-removed", { before: address(previous) });
      continue;
    }
    matched.add(current);
    const a = previous.field,
      b = current.field;
    const emit = (risk, code, detail = {}) =>
      add(risk, code, { before: address(previous), after: address(current), ...detail });
    if (a.binding.key !== b.binding.key) emit("high", "key-changed");
    if (a.binding.row !== b.binding.row) emit("high", "row-key-changed");
    if (!equal(a.binding.path, b.binding.path)) emit("high", "path-moved");
    const prior = previous.category.repeat,
      later = current.category.repeat;
    if (!!prior !== !!later) emit("high", "row-mode-changed");
    else if (prior) {
      const pair = JSON.stringify([prior.rows, later.rows]);
      if (!groups.has(pair)) {
        groups.add(pair);
        if (prior.rows !== later.rows) emit("high", "row-storage-changed");
        if (prior.order !== later.order) emit("high", "row-order-changed");
      }
    }
    constraints(a, b, emit);
    if (a.default !== b.default)
      emit("inherited", "default-changed", {
        explicit: "unchanged-by-default",
        inherited: "uses-new-default",
      });
    if (
      a.id !== b.id ||
      a.label !== b.label ||
      a.description !== b.description ||
      previous.category.id !== current.category.id
    )
      emit("display", "field-presentation");
    if (!equal(a.when, b.when) || !equal(previous.category.when, current.category.when))
      emit("display", "visibility-changed");
  }
  for (const row of right.targets.values())
    if (!matched.has(row) && !old.partial)
      add("compatible", "field-added", { after: address(row) });
  if (!old.partial && !next.partial) {
    const layout = (s) =>
      s.categories.map((c) => [c.id, c.label, c.description, c.items.map((f) => f.id)]);
    if (
      !changes.some((c) => c.code === "field-added" || c.code === "field-removed") &&
      !equal(layout(old), layout(next))
    )
      add("display", "layout-changed");
    if (!equal(old.messages, next.messages)) add("display", "translations-changed");
  }
  const counts = { high: 0, inherited: 0, compatible: 0, display: 0, review: review.length };
  for (const change of changes) counts[change.risk]++;
  const status = counts.high
    ? "high"
    : counts.review
      ? "review"
      : counts.inherited
        ? "inherited"
        : counts.compatible
          ? "compatible"
          : counts.display
            ? "display"
            : "unchanged";
  return { status, counts, changes, review };
}
