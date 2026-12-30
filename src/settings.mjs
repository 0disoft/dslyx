import { callbackState } from "./callback-state.mjs";
import { rowPresent } from "./bindings.mjs";
import { lastSave } from "./restore.mjs";
import { choiceToken, planReview } from "./conflicts.mjs";
import { cellId } from "./rows.mjs";
import { defineFields, validate } from "./fields.mjs";

import { bindForm } from "./addressed.mjs";
export { callbackForm, hostForm, adaptFlatForm } from "./addressed.mjs";
function ready(view) {
  return view?.status === "ready" && Number.isSafeInteger(view.revision) && view.value != null;
}

// Callback owners perform an atomic compare-and-write and return the authoritative
// snapshot. accept() also handles out-of-order subscription or reload responses.
export function flatCallbackForm(initial, write) {
  if (!ready(initial) || typeof write !== "function")
    throw TypeError("Expected a ready snapshot and write callback");
  const state = callbackState(initial, (next) => {
    if (!ready(next)) throw TypeError("Expected a ready snapshot");
  });
  return {
    ...state.snapshots,
    async mutate(operations, expectedRevision) {
      if (operations.some((op) => op.path.length !== 1))
        throw Error("Flat callback requires one literal path segment");
      if (!state.canWrite(expectedRevision)) return false;
      const result = await write(structuredClone(operations), expectedRevision);
      if (result.snapshot) state.snapshots.accept(result.snapshot);
      return result.ok === true && state.confirms(result.snapshot, expectedRevision);
    },
  };
}

export function createEditor({ form, fields, mode = "staged", groups = [] }) {
  if (groups.length && mode !== "staged") throw Error("Repeated settings require staged mode");
  return makeEditor(bindForm(form, fields, groups), fields, mode);
}

export function createFlatEditor({ form, fields, mode = "staged" }) {
  return makeEditor(form, fields, mode);
}

function makeEditor(form, fields, mode) {
  const addressed = !!form.targets;
  const result = (ok, unknown = false) =>
    addressed ? (ok ? "applied" : unknown ? "unknown" : "refused") : ok;
  const baseline = new Map();
  const origins = new Map();
  let reviewPlan;
  let uncertain = false;
  function capture(id) {
    if (addressed) origins.set(id, form.rows?.order(id) ? view : view.base[id]);
    baseline.set(id, { initial: view.value[id], overridden: Object.hasOwn(view.user ?? {}, id) });
  }
  if (!["staged", "immediate"].includes(mode)) throw TypeError("Unknown save mode");
  const schema = form.byId ?? defineFields(fields);
  const history = addressed ? lastSave(schema) : undefined;
  let restoring;
  const listeners = new Set();
  const draft = new Map();
  let view = form.getSnapshot();
  // Row validation can disable a ready host revision without undoing its ordering fence.
  const hasRevision = (state) =>
    ready(state) ||
    (form.rows && state.status === "invalid-rows" && Number.isSafeInteger(state.revision));
  let latestRevision = hasRevision(view) ? view.revision : -Infinity;
  let revision, failure, pending, inFlight, snapshot;
  let disposed = false;

  // Only addressed forms own their projected user data. Flat forms can mutate it in place.
  let overrideSource, overrideKeys;
  function publish() {
    if (form.rows && ready(view) && !pending) {
      if (form.rows.prune(view, draft)) overrideSource = undefined;
    }
    for (const id of origins.keys())
      if (!draft.has(id)) {
        origins.delete(id);
        baseline.delete(id);
      }
    const values = { ...view.value };
    const errors = Object.create(null);
    const changes = [];
    for (const [id, op] of draft) {
      const value = op.op === "unset" ? view.base?.[id] : op.value;
      if (Object.hasOwn(values, id)) values[id] = value;
      else Object.defineProperty(values, id, { value, enumerable: true, configurable: true });
      if (op.op === "set") {
        const issue = validate(schema.get(id), value);
        if (issue) errors[id] = issue;
      }
      const before = view.value?.[id];
      const inherit = op.op === "unset";
      if (addressed) {
        const { initial, overridden } = baseline.get(id);
        changes.push({ id, target: form.targets.get(id), initial, overridden, before, after: value, inherit });
      } else changes.push({ id, before, after: value, inherit });
    }
    const conflict =
      draft.size > 0 && ready(view) && (uncertain || revision !== view.revision) && !pending;
    const writable = ready(view) && view.writable === true;
    if (restoring && draft.get(restoring.path[0]) !== restoring) restoring = undefined;
    reviewPlan =
      addressed && conflict
        ? planReview(form, view, changes, origins, uncertain, restoring?.path[0], reviewPlan)
        : undefined;

    const restores = history && ready(view) && !pending ? history.check(view) : [];
    if (addressed && overrideSource !== view.user) {
      overrideSource = view.user;
      overrideKeys = Object.keys(view.user);
    }
    snapshot = {
      ...(history ? { restores } : {}),
      ...(reviewPlan ? { review: reviewPlan.items } : {}),
      mode,
      uncertain,
      values,
      errors,
      changes,
      revision,
      currentRevision: view.revision,
      overrides: addressed ? overrideKeys.slice() : Object.keys(view.user ?? {}),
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
    if (hasRevision(next)) {
      if (next.revision < latestRevision) return;
      latestRevision = next.revision;
    }
    view = next;
    publish();
  }
  const unsubscribe = form.subscribe(refresh);
  function dispose() {
    if (disposed) return;
    disposed = true;
    history?.clear();
    restoring = undefined;
    if (history) snapshot = { ...snapshot, restores: [] };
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

  function changeRows(group, action, key, before) {
    if (!form.rows || disposed || !snapshot.writable || pending || snapshot.conflict)
      throw Error("Cannot change rows while unavailable, saving or in conflict");
    const current = form.syncRowState();
    if (!ready(current) || !current.writable || current.revision !== view.revision) {
      refresh();
      throw Error("Settings changed. Review the current row order.");
    }
    const changed = form.rows.change(group, snapshot.values, action, key, before);
    for (const id of changed.removed) {
      draft.delete(id);
      baseline.delete(id);
    }
    view = form.getSnapshot();
    const value = JSON.stringify(changed.sequence);
    if (view.value[changed.id] === value) {
      draft.delete(changed.id);
      if (!draft.size) revision = undefined;
      publish();
    } else edit(changed.id, { op: "set", path: [changed.id], value });
    return changed.key;
  }

  function edit(id, op) {
    const field = schema.get(id);
    if (form.rows && !form.rows.active(id, snapshot.values)) throw Error("Inactive row");
    if (!field) throw RangeError("Unknown field: " + id);
    if (disposed || !snapshot.writable) return;
    if (!draft.size) revision = view.revision;
    if (!draft.has(id)) capture(id);
    if (
      op.op === "set" &&
      field.type === "number" &&
      typeof op.value === "string" &&
      op.value.trim()
    )
      op.value = Number(op.value);
    // Only a dispatched field can still change underneath a local revert.
    if (
      !inFlight?.has(id) &&
      (op.op === "unset"
        ? !Object.hasOwn(view.user ?? {}, id)
        : (!addressed || Object.hasOwn(view.user, id)) && Object.is(view.value[id], op.value))
    )
      draft.delete(id);
    else draft.set(id, op);
    if (!draft.size) {
      revision = undefined;
      uncertain = false;
    }
    failure = undefined;
    publish();
    if (mode === "immediate" && !restoring && snapshot.canSave) return save();
  }

  function matchesReview(current) {
    if (!reviewPlan) return true;
    // Recheck even a silent same-revision update. Never publish this verification plan.
    const changes = snapshot.changes.map(change => ({
      ...change,
      before: current.value[change.id],
      after: change.inherit ? current.base[change.id] : change.after,
    }));
    const { items } = planReview(
      form, current, changes, origins, uncertain, restoring?.path[0], reviewPlan, true,
    );
    return items.length === reviewPlan.items.length &&
      items.every((item, i) => choiceToken(item) === choiceToken(reviewPlan.items[i]));
  }

  function liveReview(review) {
    if (review !== snapshot || !snapshot.writable || review.currentRevision !== view.revision)
      return;
    const current = form.getSnapshot();
    if (
      ready(current) &&
      current.writable &&
      current.revision === view.revision &&
      matchesReview(current) &&
      review === snapshot
    )
      return current;
    refresh();
  }

  function save() {
    if (disposed) return Promise.resolve(result(false, uncertain));
    if (pending) return pending;
    if (!snapshot.canSave) return Promise.resolve(result(false, uncertain));
    const sent = new Map(draft);
    inFlight = sent;
    const original = view;
    const fence = revision;
    const onlyField = sent.size === 1 ? sent.keys().next().value : null;
    failure = undefined;
    pending = Promise.resolve().then(async () => {
      let accepted = false;
      try {
        if (disposed) return result(false);
        if (!ready(view) || !view.writable || view.revision !== fence) return result(false);
        const ok = await form.mutate([...sent.values()], fence);
        if (disposed) return result(false, addressed);
        refresh();
        // Never retire a draft on an acknowledgement alone.
        accepted =
          (addressed ? ok === "applied" : ok === true) &&
          ready(view) &&
          (addressed ? view.revision > fence : view.revision >= fence) &&
          [...sent].every(([id, op]) =>
            op.op === "unset"
              ? !Object.hasOwn(view.user ?? {}, id) &&
                (!addressed ||
                  (rowPresent(view.source.value, schema.get(id).binding) &&
                    (!form.rows?.order(id) || view.value[id] === op.value)))
              : (!addressed || Object.hasOwn(view.user, id)) && Object.is(view.value[id], op.value),
          );
        if (accepted) {
          history?.record(sent, original, view);
          // Keep edits made after dispatch, even when they restored the old value.
          for (const [id, op] of sent) if (draft.get(id) === op) draft.delete(id);
          // The returned snapshot can include other writers' changes. A queued
          // field must keep its old fence until the user reviews that change.
          const inheritedChanged = (id) =>
            addressed && draft.get(id).op === "unset" && !Object.is(origins.get(id), view.base[id]);
          const changedElsewhere = [...draft.keys()].some(
            (id) =>
              inheritedChanged(id) ||
              (!sent.has(id) &&
                (!Object.is(original.value[id], view.value[id]) ||
                  Object.hasOwn(original.user ?? {}, id) !== Object.hasOwn(view.user ?? {}, id))),
          );
          for (const id of draft.keys())
            if (sent.has(id)) {
              const previous = origins.get(id);
              const reviewDefault = inheritedChanged(id);
              capture(id);
              if (reviewDefault) origins.set(id, previous);
            }
          revision = draft.size ? (changedElsewhere ? fence : view.revision) : undefined;
        } else {
          uncertain = addressed && ok !== "refused";
          if (uncertain) history?.clear();
          failure = { id: onlyField, code: uncertain ? "unknown" : "refused" };
        }
      } catch (error) {
        if (disposed) return result(false, addressed);
        uncertain = addressed;
        history?.clear();
        try {
          refresh();
        } catch (readError) {
          if (!addressed) throw readError;
          view = { ...view, status: "unavailable", writable: false };
        }
        failure = {
          id: sent.has(error?.field) ? error.field : onlyField,
          code: addressed ? "unknown" : "failed",
        };
      } finally {
        inFlight = undefined;
        pending = undefined;
        if (!disposed) publish();
      }
      if (accepted && mode === "immediate" && !restoring && snapshot.canSave) return save();
      return result(accepted, uncertain);
    });
    publish();
    return pending;
  }

  return {
    fields: schema,
    rows(group) {
      if (!form.rows) throw Error("No repeat groups");
      return form.rows.list(group, snapshot.values);
    },
    addRow(group, before) {
      return changeRows(group, "add", undefined, before);
    },
    removeRow(group, key) {
      changeRows(group, "remove", key);
    },
    moveRow(group, key, before) {
      changeRows(group, "move", key, before);
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!disposed) listeners.add(listener);
      return () => listeners.delete(listener);
    },
    target(id, row = undefined) {
      if (row !== undefined) {
        const cell = form.rows?.cells.get(cellId(id, row));
        if (!cell || cell.key !== row || cell.field.sourceId !== id)
          throw Error("Unknown repeated field or row: " + id);
        id = cell.field.id;
      }
      if (!schema.has(id)) throw Error("Unknown screen field: " + id);
      return addressed ? form.targets.get(id) : id;
    },
    locate: addressed ? form.locate : undefined,
    read(target) {
      return snapshot.values[form.locate(target)];
    },
    set(target, value) {
      const id = addressed ? form.locate(target) : target;
      if (form.rows?.order(id)) throw Error("Use row operations");
      return edit(id, { op: "set", path: [id], value });
    },
    unset(target) {
      const id = addressed ? form.locate(target) : target;
      if (form.rows?.order(id)) throw Error("Use row operations");
      return edit(id, { op: "unset", path: [id] });
    },
    save,
    stageRestore(review, id) {
      if (!history || disposed || pending || draft.size) return false;
      const current = liveReview(review);
      if (!current) return false;
      const op = history.inverse(current, id);
      if (!op) {
        if (review.restores.some((item) => item.id === id && !item.changed)) {
          view = current;
          publish();
        }
        return false;
      }
      view = current;
      revision = current.revision;
      failure = undefined;
      restoring = op;
      capture(id);
      draft.set(id, op);
      publish();
      return true;
    },
    discard() {
      if (pending || disposed) return;
      draft.clear();
      baseline.clear();
      uncertain = false;
      failure = revision = undefined;
      publish();
    },
    resolveReview(review, decisions) {
      if (disposed || !reviewPlan || !liveReview(review)) return false;
      const next = reviewPlan.resolve(draft, decisions);
      if (!next || review !== snapshot) return false;
      draft.clear();
      for (const [id, op] of next) {
        draft.set(id, op);
        capture(id);
      }
      revision = draft.size ? view.revision : undefined;
      uncertain = false;
      failure = undefined;
      publish();
      return true;
    },
    // Only rebase against the exact revision the user reviewed.
    rebase(review, decisions = []) {
      if (disposed || !snapshot.conflict) return false;
      if (addressed) {
        if (!liveReview(review) || !Array.isArray(decisions) || decisions.length !== draft.size)
          return false;
        const selected = new Map();
        for (const decision of decisions) {
          if (!decision) return false;
          const { target, action } = decision;
          let id;
          try {
            id = form.locate(target);
          } catch {
            return false;
          }
          if (!draft.has(id) || selected.has(id) || !["keep", "discard"].includes(action))
            return false;
          if (form.rows?.order(id) && action === "keep") return false;
          selected.set(id, action);
        }
        // Legacy rebase can only discard row insertions, never keep their dependent cells.
        if (form.rows && reviewPlan.items.some(item =>
          selected.get(item.id) === "keep" && form.rows.cells.has(item.id) &&
          (item.parent || !item.canKeep)
        )) return false;
        for (const [id, action] of selected) {
          if (action === "discard") draft.delete(id);
          else capture(id);
        }
        uncertain = false;
      } else if (review !== view.revision) return false;
      revision = draft.size ? view.revision : undefined;
      failure = undefined;
      publish();
      return true;
    },
    dispose,
  };
}
