import { bindings, identity } from "./bindings.mjs";
import { validate } from "./fields.mjs";

const token = (key) =>
  typeof key === "string" &&
  /^[a-z0-9][a-z0-9_.-]*$/i.test(key) &&
  !["constructor", "prototype"].includes(key);
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const canIssueRowKey = () => typeof globalThis.crypto?.randomUUID === "function";
export const orderId = (group) => "@order:" + group.id;
export const cellId = (id, row) => id + ":" + row;

export function validateGroups(fields, groups) {
  const roots = new Set(fields.map((f) => f.binding.path[0]));
  const keys = new Set(fields.map((f) => f.binding.key));
  const ids = new Set(fields.map((f) => f.id));
  const names = new Set();
  for (const group of groups) {
    const { rows, order } = group.repeat;
    if (!token(group.id) || names.has(group.id) || !group.items.length)
      throw Error("Invalid repeat group: " + group.id);
    names.add(group.id);
    const prefixes = ["@row:" + group.id + ":", ...group.items.map((field) => field.id + ":")];
    for (const { id } of fields) {
      if (
        id === orderId(group) ||
        id === "@add:" + group.id ||
        prefixes.some((prefix) => id.startsWith(prefix) && token(id.slice(prefix.length)))
      )
        throw Error("Screen ID collides with repeat controls: " + id);
    }
    for (const root of [rows, order]) {
      if (!token(root) || roots.has(root)) throw Error("Duplicate or invalid row storage: " + root);
      roots.add(root);
    }
    bindings(group.items);
    for (const field of group.items) {
      const b = field.binding;
      if (
        !token(field.id) ||
        ids.has(field.id) ||
        b.row !== undefined ||
        b.path.length !== 1 ||
        keys.has(b.key) ||
        field.validate ||
        field.type === "custom" ||
        validate(field, field.default)
      )
        throw Error("Invalid repeated field: " + field.id);
      ids.add(field.id);
      keys.add(b.key);
    }
    if (keys.has(order)) throw Error("Duplicate row order key: " + order);
    keys.add(order);
  }
}

export function rowState(view, group, collectOwned = true) {
  const { rows, order } = group.repeat;
  const values = view.value?.[rows];
  const sequence = view.value?.[order];
  if (!record(values) || !Array.isArray(sequence)) return null;
  const members = new Set(sequence);
  if (members.size !== sequence.length || Object.keys(values).length !== sequence.length)
    return null;
  for (const key of members)
    if (!token(key) || !Object.hasOwn(values, key) || !record(values[key])) return null;
  const inherited = view.base?.[rows] ?? {};
  if (!record(inherited) || Object.keys(inherited).some((key) => !Object.hasOwn(values, key)))
    return null;
  const owned = new Set();
  if (collectOwned) {
    const user = view.user?.[rows] ?? {};
    for (const key of members)
      if (Object.hasOwn(user, key) && !Object.hasOwn(inherited, key)) owned.add(key);
  }
  return { sequence, members, owned };
}

// Structural edits share the same revision fence as ordinary fields. Internally the
// order is a canonical string so snapshot comparison is independent of array identity.
export function rowBindings(groups, register, unregister) {
  const indexes = new Map();
  const byOrder = new Map();
  const cells = new Map();
  for (const group of groups) {
    const { order } = group.repeat;
    const id = orderId(group);
    const index = {
      group,
      id,
      issued: new Set(),
      known: new Set(),
      retired: new Set(),
      sequence: [],
      members: new Set(),
      orderText: "[]",
      draftOrder: undefined,
      owned: new Set(),
    };
    indexes.set(group.id, index);
    byOrder.set(id, index);
    register({
      id,
      label: group.label,
      type: "custom",
      binding: { key: order, path: [order] },
      order: true,
      restorable: group.restorable === true,
    });
  }
  function ensure(index, key) {
    if (index.known.has(key)) return;
    const { group } = index;
    for (const f of group.items) {
      const id = cellId(f.id, key);
      const field = {
        ...f,
        id,
        sourceId: f.id,
        binding: {
          key: f.binding.key,
          row: key,
          path: [group.repeat.rows, key, f.binding.path[0]],
        },
      };
      register(field);
      cells.set(id, { index, key, field });
    }
    index.known.add(key);
  }
  function prune(view, draft) {
    let removed = false;
    for (const index of indexes.values()) {
      const layout = draft.get(index.id);
      if (!layout) index.draftOrder = undefined;
      // sync registers every live key, so only extra keys can need pruning.
      if (index.known.size === index.members.size) continue;
      const retained = layout && current(index, layout.value).members;
      for (const key of index.known) {
        if (index.members.has(key) || retained?.has(key)) continue;
        const ids = index.group.items.map((f) => cellId(f.id, key));
        if (ids.some((id) => draft.has(id))) continue;
        for (const id of ids) {
          unregister(id);
          cells.delete(id);
          for (const layer of [view.value, view.base, view.user]) delete layer[id];
        }
        removed = true;
        index.known.delete(key);
        index.issued.delete(key);
      }
    }
    return removed;
  }
  let latest = -Infinity;
  function sync(view) {
    if (view.status !== "ready" || view.revision < latest) return true;
    latest = view.revision;
    const states = new Map();
    for (const index of indexes.values()) {
      const state = rowState(view, index.group);
      if (!state || state.sequence.some((key) => index.retired.has(key))) return false;
      states.set(index, state);
    }
    for (const [index, state] of states) {
      const live = state.members;
      for (const key of index.sequence) if (!live.has(key)) index.retired.add(key);
      index.sequence = state.sequence.slice();
      index.members = live;
      index.orderText = JSON.stringify(index.sequence);
      index.owned = state.owned;
      for (const key of state.sequence) ensure(index, key);
    }
    return true;
  }
  function project(view) {
    for (const index of indexes.values()) {
      // Hosts can retain raw arrays during reload. Only expose the last validated order.
      if (view.value && Object.hasOwn(view.value, index.id))
        view.value[index.id] = index.orderText;
      if (Object.hasOwn(view.base, index.id))
        view.base[index.id] = JSON.stringify(view.base[index.id]);
      if (Object.hasOwn(view.user, index.id))
        view.user[index.id] = JSON.stringify(view.user[index.id]);
    }
    if (view.status !== "ready") return;
    for (const [id, { field }] of cells) {
      if (!Object.hasOwn(view.base, id)) view.base[id] = field.default;
      if (!Object.hasOwn(view.value, id)) view.value[id] = view.base[id];
    }
  }
  function current(index, text) {
    text ??= "[]";
    if (text === index.orderText) return index;
    if (index.draftOrder?.text !== text) {
      const sequence = JSON.parse(text);
      index.draftOrder = { text, sequence, members: new Set(sequence) };
    }
    return index.draftOrder;
  }
  function list(groupId, values) {
    const index = indexes.get(groupId);
    if (!index) throw Error("Unknown repeat group: " + groupId);
    return current(index, values[index.id]).sequence.map((key) => ({
      key,
      removable: index.owned.has(key) || (!index.members.has(key) && index.issued.has(key)),
    }));
  }
  function change(groupId, values, action, key, before) {
    const index = indexes.get(groupId);
    const rows = list(groupId, values);
    const sequence = rows.map((r) => r.key);
    if (action === "add") {
      if (!canIssueRowKey())
        throw Error("Cannot issue a row key. Open the editor on localhost or HTTPS.");
      key = "r-" + globalThis.crypto.randomUUID();
      if (index.known.has(key) || index.retired.has(key)) throw Error("Row key reused");
    } else {
      const entry = rows.find((r) => r.key === key);
      if (!entry || (action === "remove" && !entry.removable))
        throw Error("Unknown or inherited row");
      sequence.splice(sequence.indexOf(key), 1);
    }
    if (action !== "remove") {
      const at = before === undefined ? sequence.length : sequence.indexOf(before);
      if (at < 0) throw Error("Unknown insertion point");
      sequence.splice(at, 0, key);
    }
    if (action === "add") {
      index.issued.add(key);
      ensure(index, key);
    }
    return {
      key,
      id: index.id,
      sequence,
      removed: action === "remove" ? index.group.items.map((f) => cellId(f.id, key)) : [],
    };
  }
  function operations(view, ops, targets) {
    const result = [];
    const layouts = new Map();
    const edits = new Map();
    for (const op of ops) {
      const id = op.path[0];
      const cell = cells.get(id);
      if (cell) {
        if (!edits.has(cell.index)) edits.set(cell.index, []);
        edits.get(cell.index).push(cell.key);
      } else if (byOrder.has(id) && !layouts.has(id)) layouts.set(id, op);
    }
    for (const index of indexes.values()) {
      const { group, id } = index;
      const { rows, order } = group.repeat;
      const layout = layouts.get(id);
      const live = rowState(view, group, layout?.op === "set");
      if (!live) return null;
      const next = layout ? JSON.parse(layout.value) : live.sequence;
      const previous = live.members;
      const remaining = layout ? new Set(next) : previous;
      if (remaining.size !== next.length) return null;
      for (const key of edits.get(index) ?? []) if (!remaining.has(key)) return null;
      if (!layout) continue;
      const target = targets.get(id);
      if (layout.op === "unset") {
        if (
          JSON.stringify(view.base?.[order]) !== layout.value ||
          remaining.size !== previous.size ||
          next.some((key) => !previous.has(key))
        )
          return null;
        result.push({ op: "unset", target, path: [order] });
        continue;
      }
      for (const row of previous)
        if (!remaining.has(row)) {
          if (!live.owned.has(row)) return null;
          result.push({ op: "unset", target: { ...target, row }, path: [rows, row] });
        }
      for (const row of next)
        if (!previous.has(row)) {
          if (!index.issued.has(row)) return null;
          const value = Object.fromEntries(group.items.map((f) => [f.binding.path[0], f.default]));
          result.push({ op: "set", target: { ...target, row }, path: [rows, row], value });
        }
      result.push({ op: "set", target, path: [order], value: next });
    }
    return result;
  }
  return {
    sync,
    prune,
    project,
    list,
    change,
    operations,
    cells,
    layout(id) {
      return byOrder.get(id);
    },
    active(id, values) {
      const cell = cells.get(id);
      return !cell || current(cell.index, values[cell.index.id]).members.has(cell.key);
    },
    order(id) {
      return byOrder.has(id);
    },
  };
}
