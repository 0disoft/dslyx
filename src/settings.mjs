import { defineFields } from "./fields.mjs";

// Scalar settings use the same single-segment paths as DSH ConfigForm.set/unset.
function ready(view) {
  return view?.status === "ready" && Number.isSafeInteger(view.revision) && view.value != null;
}

// Callback owners perform an atomic compare-and-write and return the authoritative
// snapshot. accept() also handles out-of-order subscription or reload responses.
export function callbackForm(initial, write) {
  if (!ready(initial) || typeof write !== "function")
    throw TypeError("Expected a ready snapshot and write callback");
  let view = initial;
  const listeners = new Set();
  function accept(next) {
    if (!ready(next)) throw TypeError("Expected a ready snapshot");
    if (next.revision <= view.revision) return false;
    view = next;
    for (const listener of listeners) listener();
    return true;
  }
  return {
    accept,
    getSnapshot: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async mutate(operations, expectedRevision) {
      if (!view.writable || expectedRevision !== view.revision) return false;
      const result = await write(structuredClone(operations), expectedRevision);
      if (result.snapshot) accept(result.snapshot);
      return (
        result.ok === true &&
        result.snapshot?.revision === view.revision &&
        view.revision > expectedRevision
      );
    },
  };
}

function validate(field, value) {
  if (field.type === "toggle" && typeof value !== "boolean") return "boolean";
  if (field.type === "select" && !field.options.some((option) => option.value === value))
    return "choice";
  if (field.type === "number") {
    if (!Number.isFinite(value)) return "number";
    if (field.integer && !Number.isInteger(value)) return "integer";
    if (value < field.min || value > field.max) return "range";
  }
  if (field.type === "text") {
    if (typeof value !== "string" || (field.required && !value.trim())) return "text";
    if (value.length > field.maxLength) return "length";
  }
  return field.validate?.(value);
}

export function createEditor({ form, fields, mode = "staged" }) {
  if (!["staged", "immediate"].includes(mode)) throw TypeError("Unknown save mode");
  const schema = defineFields(fields);
  const listeners = new Set();
  const draft = new Map();
  let view = form.getSnapshot();
  let latestReady = ready(view) ? view.revision : -Infinity;
  let revision, failure, pending, inFlight, snapshot;
  let disposed = false;

  function publish() {
    const values = { ...view.value };
    const errors = Object.create(null);
    const changes = [];
    for (const [id, op] of draft) {
      const value = op.op === "unset" ? view.base?.[id] : op.value;
      Object.defineProperty(values, id, { value, enumerable: true, configurable: true });
      if (op.op === "set") {
        const issue = validate(schema.get(id), value);
        if (issue) errors[id] = issue;
      }
      changes.push({ id, before: view.value?.[id], after: value, inherit: op.op === "unset" });
    }
    const conflict = draft.size > 0 && ready(view) && revision !== view.revision && !pending;
    const writable = ready(view) && view.writable === true;
    snapshot = {
      mode,
      values,
      errors,
      changes,
      revision,
      currentRevision: view.revision,
      overrides: Object.keys(view.user ?? {}),
      writable,
      conflict,
      pending: Boolean(pending),
      status: view.status,
      failure,
      canSave: writable && !!draft.size && !pending && !conflict && !Object.keys(errors).length,
    };
    for (const listener of listeners) listener();
  }
  function refresh() {
    if (disposed) return;
    const next = form.getSnapshot();
    // Loading and error snapshots must not reset the revision fence.
    if (ready(next)) {
      if (next.revision < latestReady) return;
      latestReady = next.revision;
    }
    view = next;
    publish();
  }
  const unsubscribe = form.subscribe(refresh);
  function dispose() {
    if (disposed) return;
    disposed = true;
    listeners.clear();
    unsubscribe();
  }
  try {
    refresh();
  } catch (error) {
    try {
      dispose();
    } catch (rollback) {
      throw new AggregateError([error, rollback], "Editor subscription rollback failed", {
        cause: error,
      });
    }
    throw error;
  }

  function edit(id, op) {
    const field = schema.get(id);
    if (!field) throw RangeError("Unknown field: " + id);
    if (disposed || !snapshot.writable) return;
    if (!draft.size) revision = view.revision;
    if (op.op === "set" && field.type === "number" && typeof op.value === "string" && op.value.trim())
      op.value = Number(op.value);
    // Only a dispatched field can still change underneath a local revert.
    if (
      !inFlight?.has(id) &&
      (op.op === "unset" ? !Object.hasOwn(view.user ?? {}, id) : Object.is(view.value[id], op.value))
    )
      draft.delete(id);
    else draft.set(id, op);
    if (!draft.size) revision = undefined;
    failure = undefined;
    publish();
    if (mode === "immediate" && snapshot.canSave) return save();
  }

  function save() {
    if (disposed) return Promise.resolve(false);
    if (pending) return pending;
    if (!snapshot.canSave) return Promise.resolve(false);
    const sent = new Map(draft);
    inFlight = sent;
    const original = view;
    const fence = revision;
    const onlyField = sent.size === 1 ? sent.keys().next().value : null;
    failure = undefined;
    pending = Promise.resolve().then(async () => {
      let accepted = false;
      try {
        if (disposed) return false;
        if (!ready(view) || !view.writable || view.revision !== fence) return false;
        const ok = await form.mutate([...sent.values()], fence);
        if (disposed) return false;
        refresh();
        // Never retire a draft on an acknowledgement alone.
        accepted =
          ok === true &&
          ready(view) &&
          view.revision >= fence &&
          [...sent].every(([id, op]) =>
            op.op === "unset"
              ? !Object.hasOwn(view.user ?? {}, id)
              : Object.is(view.value[id], op.value),
          );
        if (accepted) {
          // Keep edits made after dispatch, even when they restored the old value.
          for (const [id, op] of sent) if (draft.get(id) === op) draft.delete(id);
          // The returned snapshot can include other writers' changes. A queued
          // field must keep its old fence until the user reviews that change.
          const changedElsewhere = [...draft.keys()].some(
            (id) =>
              !sent.has(id) &&
              (!Object.is(original.value[id], view.value[id]) ||
                Object.hasOwn(original.user ?? {}, id) !== Object.hasOwn(view.user ?? {}, id)),
          );
          revision = draft.size ? (changedElsewhere ? fence : view.revision) : undefined;
        } else failure = { id: onlyField, code: "refused" };
      } catch (error) {
        if (disposed) return false;
        refresh();
        failure = { id: sent.has(error?.field) ? error.field : onlyField, code: "failed" };
      } finally {
        inFlight = undefined;
        pending = undefined;
        if (!disposed) publish();
      }
      if (accepted && mode === "immediate" && snapshot.canSave) return save();
      return accepted;
    });
    publish();
    return pending;
  }

  return {
    fields: schema,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!disposed) listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (id, value) => edit(id, { op: "set", path: [id], value }),
    unset: (id) => edit(id, { op: "unset", path: [id] }),
    save,
    discard() {
      if (pending || disposed) return;
      draft.clear();
      failure = revision = undefined;
      publish();
    },
    // Only rebase against the exact revision the user reviewed.
    rebase(reviewedRevision) {
      if (disposed || !snapshot.conflict || reviewedRevision !== view.revision) return false;
      revision = reviewedRevision;
      failure = undefined;
      publish();
      return true;
    },
    dispose,
  };
}
