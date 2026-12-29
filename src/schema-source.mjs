import { lstatSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import ts from "typescript";
import { createGraph, location, walk } from "./modules.mjs";
import { readOptionalFile } from "./check-file.mjs";
import { safePath } from "./scaffold.mjs";
import { wiring } from "./doctor.mjs";
import { validateCategories } from "./starter.mjs";
import { validate } from "./fields.mjs";
import { bindings } from "./bindings.mjs";
import { validateGroups } from "./rows.mjs";

const dynamic = Symbol("dynamic");
function incomplete(value) {
  return (
    value === dynamic ||
    (value !== null && typeof value === "object" && Object.values(value).some(incomplete))
  );
}

function reader(root, review) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const text = readOptionalFile(safePath(root, file));
    if (text === undefined) return;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    if (source["parseDiagnostics"].length) throw Error("Invalid syntax in " + file);
    cache.set(file, source);
    return source;
  }
  const graph = createGraph(load);
  const active = new Set();
  const consumed = new Set();
  function mutated() {
    let found = false;
    for (const source of cache.values()) {
      walk(source, (node) => {
        let target;
        if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
        )
          target = node.left;
        else if (ts.isDeleteExpression(node)) target = node.expression;
        else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const name = node.expression.name.text;
          if (
            [
              "push",
              "pop",
              "splice",
              "shift",
              "unshift",
              "reverse",
              "sort",
              "fill",
              "copyWithin",
            ].includes(name)
          )
            target = node.expression.expression;
          if (
            node.expression.expression.getText() === "Object" &&
            ["assign", "defineProperty", "defineProperties"].includes(name)
          )
            target = node.arguments[0];
        }
        if (!target) return;
        while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target))
          target = target.expression;
        if (ts.isIdentifier(target) && consumed.has(graph.resolve(target))) {
          review.push({ code: "mutated-definition", ...location(node) });
          found = true;
        }
      });
    }
    return found;
  }
  let remaining = 100000;
  function literal(start, depth = 0) {
    const node = graph.resolve(start);
    const unknown = () => {
      review.push({ code: "dynamic-expression", ...location(start) });
      return dynamic;
    };
    if (!node || active.has(node) || depth > 80) return unknown();
    if (--remaining < 0) throw Error("Static schema exceeds the analysis limit");
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(node.operand)
    )
      return -Number(node.operand.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    consumed.add(node);
    active.add(node);
    try {
      if (ts.isArrayLiteralExpression(node))
        return node.elements.map((child) => literal(child, depth + 1));
      if (!ts.isObjectLiteralExpression(node)) return unknown();
      const data = Object.create(null);
      for (const p of node.properties) {
        if (!p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)))
          return unknown();
        const key = p.name.text;
        if (Object.hasOwn(data, key) || key === "__proto__") return unknown();
        data[key] = ts.isPropertyAssignment(p)
          ? literal(p.initializer, depth + 1)
          : ts.isShorthandPropertyAssignment(p)
            ? literal(p.name, depth + 1)
            : unknown();
      }
      return data;
    } finally {
      active.delete(node);
    }
  }
  function exported(source, name) {
    if (!graph.index(source).exports.has(name)) return;
    const node = graph.exported(source, name).node;
    if (node) return literal(node);
    review.push({ code: "unresolved-export", file: source.fileName, name });
    return dynamic;
  }
  function hostOnly(node) {
    const obj = graph.resolve(node);
    if (!obj || !ts.isObjectLiteralExpression(obj) || obj.properties.length)
      review.push({ code: "host-only", ...location(node) });
  }
  return { load, graph, exported, hostOnly, mutated };
}

export function readSchema(input) {
  const path = resolve(input);
  const project = lstatSync(path).isDirectory();
  const root = project ? path : dirname(path);
  const file = project ? "dslyx/definition.mjs" : basename(path);
  const review = [];
  const { load, exported, graph, hostOnly, mutated } = reader(root, review);
  const source = load(file);
  if (!source) throw Error("Expected a regular schema definition: " + file);
  const categories = exported(source, "categories");
  if (categories === undefined) throw Error("Missing exported categories in " + file);
  let namespace = exported(source, "namespace");
  let formId = null;
  const host = project ? wiring(root) : null;
  if (host) {
    const mounts = host.info?.settings.filter((s) => s.file === "dslyx/settings.mjs") ?? [];
    const mount = mounts.length === 1 ? mounts[0] : null;
    namespace = mount && (Object.hasOwn(mount, "namespace") ? mount.namespace : mount.id);
    if (!namespace || host.info?.uncertain)
      review.push({ code: "unverified-namespace", file: host.entry });
    const server = load(host.kit ? "src/host/index.ts" : "index.js");
    const config = server && graph.exported(server, "Config").node;
    if (
      !config ||
      !ts.isCallExpression(config) ||
      config.expression.getText() !== "createConfig" ||
      graph.resolve(config.arguments[1]) !== graph.exported(source, "categories").node
    )
      review.push({ code: "unverified-host-schema", file: server?.fileName });
    else if (config.arguments[2]) hostOnly(config.arguments[2]);
    const patch = host.read("cordis.patch.yml");
    const entries = patch
      ?.split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));
    if (
      entries?.length === 3 &&
      entries[0] === "- insert:" &&
      entries[2] === "name: " + host.pkg.name
    )
      formId = /^- id: ([\w.-]+)$/.exec(entries[1])?.[1] ?? null;
    if (!formId) review.push({ code: "unverified-form", file: "cordis.patch.yml" });
    if (formId && namespace && formId !== namespace)
      review.push({ code: "namespace-mismatch", file: "cordis.patch.yml" });
  }
  for (const s of source.statements)
    if (ts.isVariableStatement(s))
      for (const d of s.declarationList.declarations)
        if (d.name.getText() === "hostOnly") hostOnly(d.initializer ?? d);
  if (
    namespace !== undefined &&
    namespace !== null &&
    namespace !== dynamic &&
    (typeof namespace !== "string" || !namespace.trim())
  )
    throw Error("Invalid namespace");
  const messages = exported(source, "messages");
  const known = [];
  let partial = categories === dynamic || mutated();
  if (!partial && !Array.isArray(categories)) throw Error("Expected categories array in " + file);
  for (const category of partial ? [] : categories) {
    if (!category) throw Error("Invalid category in " + file);
    if (category === dynamic || incomplete(category.repeat) || category.items === dynamic) {
      partial = true;
      continue;
    }
    if (!Array.isArray(category.items)) throw Error("Expected category items in " + file);
    const items = [];
    for (const field of category.items) {
      if (!field) throw Error("Invalid field in " + file);
      const { validate: validator, ...shared } = field;
      if (field === dynamic || incomplete(shared) || field.type === "custom") {
        if (!incomplete(field)) review.push({ code: "custom-field", file, id: field.id });
        partial = true;
        continue;
      }
      if (validator !== undefined && validator !== dynamic)
        review.push({ code: "custom-validator", file, id: field.id });
      items.push(shared);
    }
    if (items.length || !category.items.length) known.push({ ...category, items });
  }
  if (partial || incomplete(categories)) {
    const fixed = known.filter((c) => !c.repeat).flatMap((c) => c.items);
    bindings(fixed);
    validateGroups(
      fixed,
      known.filter((c) => c.repeat),
    );
  } else validateCategories(known);
  for (const { items } of known)
    for (const f of items) {
      if (f.integer !== undefined && (f.type !== "number" || typeof f.integer !== "boolean"))
        throw Error("Invalid integer flag for " + f.id);
      if (f.required !== undefined && (f.type !== "text" || typeof f.required !== "boolean"))
        throw Error("Invalid required flag for " + f.id);
      if (validate(f, f.default)) throw Error("Invalid default for " + f.id);
    }
  return {
    file,
    formId,
    namespace: typeof namespace === "string" ? namespace : null,
    categories: known,
    partial,
    review,
    messages,
  };
}
