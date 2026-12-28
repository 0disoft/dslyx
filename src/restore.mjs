import { at } from "./bindings.mjs";

const explicit = (view, id) => Object.hasOwn(view.user, id);
const masked = (value) =>
  typeof value === "string" &&
  /(?:[*•●◦]{3,}|\[(?:redacted|masked|secret)\]|<(?:redacted|masked|secret)>)/i.test(value);
function present(view, field) {
  const { row, path } = field.binding;
  if (row === undefined) return true;
  const parent = at(view.source.value, path.slice(0, -1));
  return parent != null && typeof parent === "object" && !Array.isArray(parent);
}
function safe(field, view, id) {
  if (
    !field ||
    field.restorable !== true ||
    field.secret ||
    field.masked ||
    (field.type === "custom" && !field.order) ||
    !present(view, field)
  )
    return false;
  const value = view.value[id];
  return (
    (typeof value === "boolean" || Number.isFinite(value) || typeof value === "string") &&
    !masked(value) &&
    (!explicit(view, id) || Object.is(value, view.user[id]))
  );
}
function permutation(a, b) {
  const keys = new Set(JSON.parse(a)),
    next = JSON.parse(b);
  return keys.size === next.length && next.every((key) => keys.has(key));
}

// Only keep scalar projections of the last confirmed batch, never the host snapshots.
export function lastSave(schema) {
  const entries = new Map();
  function record(sent, before, after) {
    entries.clear();
    for (const id of sent.keys()) {
      const field = schema.get(id);
      if (!safe(field, before, id) || !safe(field, after, id)) continue;
      const from = before.value[id],
        to = after.value[id];
      const wasSet = explicit(before, id),
        isSet = explicit(after, id);
      if (Object.is(from, to) && wasSet === isSet) continue;
      if (field.order && (!permutation(from, to) || (!wasSet && before.base[id] !== from)))
        continue;
      entries.set(id, { from, to, wasSet, isSet, changed: false });
    }
  }
  function check(view) {
    const items = [];
    for (const [id, entry] of entries) {
      const field = schema.get(id);
      if (!safe(field, view, id)) {
        entries.delete(id);
        continue;
      }
      if (
        !Object.is(view.value[id], entry.to) ||
        explicit(view, id) !== entry.isSet ||
        (field.order && !entry.wasSet && view.base[id] !== entry.from)
      ) {
        entry.changed = true;
      }
      items.push(Object.freeze({ id, changed: entry.changed }));
    }
    return Object.freeze(items);
  }
  function inverse(view, id) {
    check(view);
    const entry = entries.get(id);
    if (!entry || entry.changed) return;
    if (entry.wasSet) return { op: "set", path: [id], value: entry.from };
    return { op: "unset", path: [id], ...(schema.get(id).order ? { value: entry.from } : {}) };
  }
  return { record, check, inverse, clear: () => entries.clear() };
}
