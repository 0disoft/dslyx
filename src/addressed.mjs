import { at, bindings, project } from "./bindings.mjs";

function scope(namespace) {
  if (typeof namespace !== "string" || !namespace.trim())
    throw Error("Expected a settings namespace");
  return namespace;
}

export function hostForm(namespace, form) {
  return {
    namespace: scope(namespace),
    subscribe: (notify) => form.subscribe(notify),
    getSnapshot: () => form.getSnapshot(),
    async commit({ operations, revision }) {
      const ops = operations.map(({ target, ...op }) => {
        if (target.namespace !== namespace) throw Error("Cross-namespace operation");
        return op;
      });
      const result = await form.mutate(ops, revision);
      return result === true ? "applied" : result === false ? "refused" : "unknown";
    },
  };
}

export function callbackForm(namespace, initial, write) {
  let view = initial;
  const listeners = new Set();
  function check(next) {
    if (next?.status !== "ready" || !Number.isSafeInteger(next.revision) || !next.value)
      throw Error("Expected a ready snapshot");
  }
  check(initial);
  if (typeof write !== "function") throw TypeError("Expected a write callback");
  function accept(next) {
    check(next);
    if (next.revision <= view.revision) return false;
    view = next;
    for (const fn of listeners) fn();
    return true;
  }
  return {
    namespace: scope(namespace),
    accept,
    getSnapshot: () => view,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async commit(request) {
      if (
        !view.writable ||
        view.revision !== request.revision ||
        request.operations.some((op) => op.target.namespace !== namespace)
      )
        return "refused";
      const result = await write(structuredClone(request));
      if (result.snapshot) accept(result.snapshot);
      if (result.outcome === "refused") return "refused";
      return result.outcome === "applied" &&
        result.snapshot?.revision === view.revision &&
        view.revision > request.revision
        ? "applied"
        : "unknown";
    },
  };
}

export function adaptFlatForm(namespace, form) {
  const adapter = hostForm(namespace, form);
  return {
    ...adapter,
    flatOnly: true,
    async commit(request) {
      if (
        request.operations.some(({ path, target }) => path.length !== 1 || target.row !== undefined)
      )
        throw Error("Flat adapter cannot write nested settings");
      return adapter.commit(request);
    },
  };
}

export function bindForm(form, input) {
  const namespace = scope(form.namespace);
  if (typeof form.commit !== "function") throw Error("Pass hostForm or callbackForm");
  const fields = input.map((f) => ({ ...f, binding: structuredClone(f.binding) }));
  const { byId, resolve } = bindings(fields);
  const targets = new Map();
  for (const {
    id,
    binding: { key, row, path },
  } of fields) {
    if (form.flatOnly && (row !== undefined || path.length !== 1))
      throw Error("Flat adapter cannot write nested settings");
    targets.set(id, Object.freeze({ namespace, key, ...(row === undefined ? {} : { row }) }));
  }
  function locate(target) {
    if (target?.namespace !== namespace) throw Error("Expected target in namespace " + namespace);
    return resolve(target).id;
  }
  return {
    targets,
    locate,
    subscribe: (fn) => form.subscribe(fn),
    getSnapshot() {
      const view = form.getSnapshot();
      return {
        ...view,
        value: view.value == null ? undefined : project(view.value, fields),
        user: project(view.user, fields),
        base: project(view.base, fields),
      };
    },
    mutate(ops, revision) {
      const operations = ops.map((op) => {
        const id = op.path[0];
        return { ...op, target: targets.get(id), path: [...byId.get(id).binding.path] };
      });
      // A fixed row disappearing is a conflict, never an implicit insert.
      const current = form.getSnapshot();
      if (current.status !== "ready" || !current.writable || current.revision !== revision)
        return "refused";
      for (const { target, path } of operations) {
        if (target.row === undefined) continue;
        const row = at(current.value, path.slice(0, -1));
        if (!row || typeof row !== "object" || Array.isArray(row)) return "refused";
      }
      return form.commit({ operations, revision });
    },
  };
}
