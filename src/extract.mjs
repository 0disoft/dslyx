import ts from "typescript";
import { readdirSync } from "node:fs";
import { parseProjectJson, readOptionalFile } from "./check-file.mjs";
import { join } from "node:path";

import { createGraph, isSource, skip, location, walk, unwrap } from "./modules.mjs";
export function* projectFiles(root, dir = "") {
  const entries = readdirSync(join(root, dir), { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    if (entry.name.startsWith(".")) continue;
    const file = dir ? dir + "/" + entry.name : entry.name;
    if (entry.isDirectory() && !skip.has(entry.name)) yield* projectFiles(root, file);
    if (entry.isFile() && (/^locale\/[^/]+\.json$/.test(file) || isSource(file))) yield file;
  }
}

function nameOf(node) {
  if (node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)))
    return node.text;
}

function localeMethod(node, method) {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== method) return false;
  const owner = unwrap(node.expression);
  return (ts.isIdentifier(owner) ? owner.text : owner.name?.text) === "locale";
}

export function extract(root, observe = undefined) {
  const records = [],
    calls = [],
    unknown = [];
  const sources = new Map();
  for (const file of projectFiles(root)) {
    // A regular entry disappearing or becoming a link invalidates this scan.
    const content = readOptionalFile(join(root, file));
    if (content === undefined) throw Error("File changed during check: " + file);
    const text = content.replace(/^\uFEFF/, "");
    const json = file.endsWith(".json");
    if (json) parseProjectJson(text, file);
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const error = /** @type {ts.SourceFile & {parseDiagnostics: readonly ts.Diagnostic[]}} */ (
      source
    ).parseDiagnostics[0];
    if (error) {
      const { line, character } = source.getLineAndCharacterOfPosition(error.start ?? 0);
      throw Error(
        file +
          ":" +
          (line + 1) +
          ":" +
          (character + 1) +
          " " +
          ts.flattenDiagnosticMessageText(error.messageText, " "),
      );
    }
    sources.set(file, source);
  }
  const graph = createGraph((path) => sources.get(path));
  for (const [file, source] of sources) {
    const json = file.endsWith(".json");
    // JSON.parse already ruled out declarations and references in locale files.
    if (!json) graph.index(source);
    const resolve = json ? (node) => node : graph.resolve;
    const literal = (node) => {
      const value = resolve(node);
      return value && ts.isStringLiteralLike(value) ? value.text : undefined;
    };
    const namespace = (node) => literal(node) ?? node?.getText();
    function object(node, visit) {
      const value = resolve(node);
      if (!value || !ts.isObjectLiteralExpression(value)) return false;
      for (const prop of value.properties) {
        const key = nameOf(prop.name);
        if (
          key === undefined ||
          !(ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop))
        ) {
          unknown.push({ ...location(prop), key: prop.getText().slice(0, 60) });
        } else visit(key, ts.isPropertyAssignment(prop) ? prop.initializer : prop.name, prop);
      }
      return true;
    }
    function dictionary(ns, lang, node, isFile = false, via = [], registration = node) {
      const record = {
        ns,
        lang,
        isFile,
        ...location(resolve(node) ?? node),
        registration: location(registration),
        via: [...via, ...graph.trace(node).via],
        entries: [],
        incomplete: false,
        hasMeta: false,
        hasUI: false,
      };
      record.hasMeta =
        isFile &&
        ts.isObjectLiteralExpression(node) &&
        node.properties.some((prop) => nameOf(prop.name) === "meta");
      record.hasUI =
        isFile &&
        ts.isObjectLiteralExpression(node) &&
        node.properties.some((prop) => nameOf(prop.name) === "ui");
      const count = unknown.length;
      const stack = new Set();
      function flatten(value, prefix) {
        const target = resolve(value);
        if (stack.has(target)) {
          graph.report(value, "cycle");
          return false;
        }
        stack.add(target);
        const ok = object(value, (key, child, prop) => {
          const path = prefix ? prefix + "." + key : key;
          if (json && path === "meta" && !ts.isObjectLiteralExpression(child))
            throw Error(file + ": expected a metadata object");
          const message = literal(child);
          if (message !== undefined) record.entries.push({ key: path, message, ...location(prop) });
          else if (!flatten(child, path)) {
            if (json) throw Error(file + ": expected text at " + path);
            unknown.push({ ...location(prop), key: path });
          }
        });
        stack.delete(target);
        return ok;
      }
      if (!flatten(node, "")) {
        if (json) throw Error(file + ": expected a JSON object");
        unknown.push({ ...location(node), key: node.getText() });
      }
      record.incomplete = unknown.length > count;
      records.push(record);
    }
    if (json) {
      const statement = source.statements[0];
      if (!ts.isExpressionStatement(statement)) throw Error(file + ": expected a JSON object");
      dictionary(null, file.slice(7, -5), statement.expression, true);
      continue;
    }
    const translators = new Map();
    function translatorFor(callee) {
      // A lexical binding distinguishes shadowed names and separate import routes.
      const binding = ts.isIdentifier(callee) ? graph.lookup(callee) : undefined;
      const cached = translators.get(binding);
      if (cached) return cached;
      const { node: fn, via } = graph.trace(callee, binding);
      if (!fn) return;
      const bound = ts.isCallExpression(fn) && localeMethod(fn.expression, "bind");
      const local = ts.isIdentifier(fn) ? graph.lookup(fn) : undefined;
      const simple = ts.isIdentifier(fn) && (local?.translator || (!local && fn.text === "t"));
      if (
        !bound && !simple &&
        !(observe && ts.isPropertyAccessExpression(callee) && callee.getText() === "store.t")
      )
        return;
      const dynamicNamespace = bound && literal(fn.arguments[0]) === undefined;
      if (dynamicNamespace) graph.report(fn, "dynamic-namespace");
      const result = {
        via,
        binding: bound ? location(fn) : undefined,
        dynamicNamespace,
        ns: bound ? namespace(fn.arguments[0]) : null,
      };
      if (bound && binding) translators.set(binding, result);
      return result;
    }
    walk(source, (node) => {
      if (
        observe &&
        file === "dslyx/definition.mjs" &&
        ts.isPropertyAssignment(node) &&
        ["label", "description"].includes(nameOf(node.name)) &&
        literal(node.initializer) !== undefined
      )
        observe({ ...location(node.initializer), key: literal(node.initializer) }, null);
      if (!ts.isCallExpression(node)) return;
      const [first, second, third] = node.arguments;
      const callee = node.expression;
      if (localeMethod(callee, "register") && second) {
        if (literal(first) === undefined) {
          graph.report(first, "dynamic-namespace");
          unknown.push({ ...location(first), key: first.getText().slice(0, 60) });
          return;
        }
        const ns = namespace(first);
        if (third && literal(second)) dictionary(ns, literal(second), third, false, [], node);
        else if (
          third ||
          !object(second, (lang, dict) =>
            dictionary(ns, lang, dict, false, graph.trace(second).via, node),
          )
        ) {
          unknown.push({ ...location(second), key: second.getText().slice(0, 60), ns });
        }
        return;
      }
      const translator = translatorFor(callee);
      if (!first || !translator) return;
      const params = resolve(second);
      let args = !second
        ? []
        : params &&
            ts.isObjectLiteralExpression(params) &&
            params.properties.every((p) => nameOf(p.name) !== undefined)
          ? params.properties.map((p) => nameOf(p.name))
          : null;
      let chain = node;
      while (
        ts.isPropertyAccessExpression(chain.parent) &&
        chain.parent.expression === chain &&
        ["replace", "replaceAll"].includes(chain.parent.name.text) &&
        ts.isCallExpression(chain.parent.parent)
      ) {
        chain = chain.parent.parent;
        const token = literal(chain.arguments[0]);
        if (token === undefined) args = null;
        else if (/^\{\w+\}$/.test(token)) args?.push(token.slice(1, -1));
      }
      calls.push({
        ...location(node),
        via: translator.via.map((step) => ({ ...step })),
        binding: translator.binding && { ...translator.binding },
        dynamicNamespace: translator.dynamicNamespace,
        ns: translator.ns,
        key: literal(first),
        expression: first.getText(),
        args,
      });
      observe?.(calls.at(-1), node);
    });
  }
  return { records, calls, unknown, graph, sources };
}
