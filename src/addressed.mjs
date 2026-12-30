import { callbackState } from "./callback-state.mjs";
import { rowBindings, validateGroups } from "./rows.mjs";
import { rowPresent, bindings, identity, project } from "./bindings.mjs";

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
  function check(next) {
    if (next?.status !== "ready" || !Number.isSafeInteger(next.revision) || !next.value)
      throw Error("Expected a ready snapshot");
  }
  check(initial);
  if (typeof write !== "function") throw TypeError("Expected a write callback");
  const state = callbackState(initial, check);
  return {
    namespace: scope(namespace),
    ...state.snapshots,
    async commit(request) {
      if (
        !state.canWrite(request.revision) ||
        request.operations.some((op) => op.target.namespace !== namespace)
      )
        return "refused";
      const result = await write(structuredClone(request));
      if (result.snapshot) state.snapshots.accept(result.snapshot);
      if (result.outcome === "refused") return "refused";
      return result.outcome === "applied" && state.confirms(result.snapshot, request.revision)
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

export function bindForm(form, input, groups = []) {
  const namespace = scope(form.namespace);
  if (typeof form.commit !== "function") throw Error("Pass hostForm or callbackForm");
  const fields = input.map((f) => ({ ...f, binding: structuredClone(f.binding) }));
  const { byId } = bindings(fields);
  const targets = new Map();
  const ids = new Map();
  const registered = new WeakMap();
  function register(field) {
    const {
      id,
      binding: { key, row, path },
    } = field;
    if (form.flatOnly && (row !== undefined || path.length !== 1))
      throw Error("Flat adapter cannot write nested settings");
    const ref = identity(field.binding);
    if (ids.has(ref) || targets.has(id)) throw Error("Duplicate row target: " + id);
    ids.set(ref, id);
    byId.set(id, field);
    const target = Object.freeze({ namespace, key, ...(row === undefined ? {} : { row }) });
    targets.set(id, target);
    registered.set(target, id);
  }
  for (const field of fields) register(field);
  if (groups.length && form.flatOnly) throw Error("Flat adapter cannot edit rows");
  validateGroups(fields, groups);
  const rows = groups.length
    ? rowBindings(groups, register, (id) => {
        ids.delete(identity(targets.get(id)));
        registered.delete(targets.get(id));
        targets.delete(id);
        byId.delete(id);
      })
    : undefined;
  function locate(target) {
    if (target?.namespace !== namespace) throw Error("Expected target in namespace " + namespace);
    const id = registered.get(target) ?? ids.get(identity(target));
    if (id === undefined) throw Error("Unknown target: " + identity(target));
    return id;
  }
  return {
    targets,
    byId,
    rows,
    locate,
    subscribe: (fn) => form.subscribe(fn),
    syncRowState() {
      const view = form.getSnapshot();
      return rows?.sync(view) ? view : undefined;
    },
    getSnapshot() {
      const view = form.getSnapshot();
      const valid = !rows || rows.sync(view);
      const all = rows ? [...byId.values()] : fields;
      const projected = {
        ...view,
        source: view,
        value: view.value == null ? undefined : project(view.value, all),
        user: project(view.user, all),
        base: project(view.base, all),
      };
      if (!valid)
        return { ...projected, status: "invalid-rows", writable: false, value: undefined };
      rows?.project(projected);
      return projected;
    },
    mutate(ops, revision) {
      const current = form.getSnapshot();
      if (current.status !== "ready" || !current.writable || current.revision !== revision)
        return "refused";
      const operations = rows ? rows.operations(current, ops, targets) : [];
      if (!operations) return "refused";
      for (const op of ops) {
        const id = op.path[0];
        if (rows?.order(id)) continue;
        const target = targets.get(id);
        const path = [...byId.get(id).binding.path];
        if (!rows?.cells.has(id) && !rowPresent(current.value, byId.get(id).binding))
          return "refused";
        operations.push({ ...op, target, path });
      }
      return form.commit({ operations, revision });
    },
  };
}
