import { defineFields } from "./fields.mjs";

const safe = (s) =>
  typeof s === "string" && !!s.trim() && !["__proto__", "constructor", "prototype"].includes(s);
export function identity(target) {
  if (!safe(target?.key) || (target.row !== undefined && !safe(target.row)))
    throw Error("Expected a field key and an optional stable row key");
  return JSON.stringify([target.key, target.row]);
}

export function bindings(fields) {
  const names = new Set();
  for (const field of fields) {
    if (names.has(field.id)) throw Error("duplicate id: " + field.id);
    names.add(field.id);
  }
  const byId = defineFields(fields);
  const targets = new Map();
  const rowGroups = new Map();
  const root = new Map();
  for (const field of fields) {
    const b = field.binding;
    if (!b) throw Error("Missing binding for " + field.id + ". Review the 1.0 migration guide.");
    const token = identity(b);
    if (targets.has(token)) throw Error("Duplicate target for " + field.id);
    targets.set(token, field);
    if (
      !Array.isArray(b.path) ||
      !b.path.length ||
      !Array.from(b.path).every(safe) ||
      (b.row !== undefined && (b.path.length !== 3 || b.path[1] !== b.row))
    )
      throw Error("Invalid storage path for " + field.id);
    if (b.row !== undefined) {
      const previous = rowGroups.get(b.key);
      if (
        previous &&
        (previous.group !== b.path[0] ||
          previous.leaf !== b.path[2] ||
          previous.type !== field.type)
      )
        throw Error("Inconsistent row binding for " + b.key);
      rowGroups.set(b.key, { group: b.path[0], leaf: b.path[2], type: field.type });
    }
    let node = root;
    for (const part of b.path) {
      if (!node.has(part)) node.set(part, new Map());
      node = node.get(part);
      if (!(node instanceof Map)) throw Error("Overlapping storage path for " + field.id);
    }
    if (node.size) throw Error("Overlapping storage path for " + field.id);
    node.set(null, field);
  }
  function resolve(ref) {
    const field = targets.get(identity(ref));
    if (!field) throw Error("Unknown target: " + identity(ref));
    return field;
  }
  return { byId, resolve };
}

export function at(object, path) {
  for (const part of path) {
    if (object == null || !Object.hasOwn(object, part)) return undefined;
    object = object[part];
  }
  return object;
}

export function rowPresent(values, { row, path }) {
  if (row === undefined) return true;
  const parent = at(values, path.slice(0, -1));
  return parent != null && typeof parent === "object" && !Array.isArray(parent);
}

export function project(object, fields) {
  const pairs = [];
  for (const {
    id,
    binding: { path },
  } of fields) {
    const parent = at(object, path.slice(0, -1));
    const key = path.at(-1);
    if (parent != null && Object.hasOwn(parent, key)) pairs.push([id, parent[key]]);
  }
  return Object.fromEntries(pairs);
}

export function put(object, path, value, remove = false) {
  if (!Array.isArray(path) || !path.length || !Array.from(path).every(safe))
    throw Error("Invalid storage path");
  let node = object;
  for (const part of path.slice(0, -1)) {
    if (!Object.hasOwn(node, part)) {
      if (remove) return;
      node[part] = {};
    }
    node = node[part];
  }
  if (remove) delete node[path.at(-1)];
  else node[path.at(-1)] = value;
}
