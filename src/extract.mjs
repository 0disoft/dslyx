import ts from "typescript";
import { readdirSync } from "node:fs";
import { readOptionalFile } from "./check-file.mjs";
import { join } from "node:path";

const skip = new Set(["node_modules", "dist", "lib", "build", "coverage", "test", "tests", "vendor"]);
function* files(root, dir = "") {
  const entries = readdirSync(join(root, dir), { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    if (entry.name.startsWith(".")) continue;
    const file = dir ? dir + "/" + entry.name : entry.name;
    if (entry.isDirectory() && !skip.has(entry.name)) yield* files(root, file);
    if (
      entry.isFile() &&
      (/^locale\/[^/]+\.json$/.test(file) ||
        (/\.[cm]?[jt]sx?$/.test(file) && !/\.(d|test|spec)\.[cm]?[jt]sx?$/.test(file)))
    )
      yield file;
  }
}

function location(node) {
  const source = node.getSourceFile();
  const pos = source.getLineAndCharacterOfPosition(node.getStart());
  return { file: source.fileName, line: pos.line + 1, column: pos.character + 1 };
}

function walk(node, fn) {
  fn(node);
  ts.forEachChild(node, (child) => {
    walk(child, fn);
  });
}

function unwrap(node) {
  while (
    node &&
    (ts.isAsExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isTypeAssertionExpression(node))
  )
    node = node.expression;
  return node;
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
  for (const file of files(root)) {
    // A regular entry disappearing or becoming a link invalidates this scan.
    const content = readOptionalFile(join(root, file));
    if (content === undefined) throw Error("File changed during check: " + file);
    const text = content.replace(/^\uFEFF/, "");
    const json = file.endsWith(".json");
    if (json) {
      try {
        JSON.parse(text);
      } catch (error) {
        throw Error(file + ": " + error.message);
      }
    }
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const error = /** @type {ts.SourceFile & {parseDiagnostics: readonly ts.Diagnostic[]}} */ (source)
      .parseDiagnostics[0];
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
    // Resolve only unambiguous lexical constants. A parameter shadows an outer key.
    const bindings = new Map();
    function declare(scope, name, value) {
      if (!ts.isIdentifier(name)) {
        for (const part of name.elements ?? []) if (part.name) declare(scope, part.name);
        return;
      }
      if (!bindings.has(scope)) bindings.set(scope, new Map());
      const table = bindings.get(scope);
      table.set(name.text, table.has(name.text) ? undefined : value);
    }
    walk(source, (node) => {
      if (ts.isParameter(node)) declare(node.parent, node.name);
      if (!ts.isVariableDeclaration(node)) return;
      if (ts.isCatchClause(node.parent)) {
        declare(node.parent, node.name);
        return;
      }
      const lexical = node.parent.flags & ts.NodeFlags.BlockScoped;
      /** @type {ts.Node} */
      let scope = node.parent;
      while (!ts.isSourceFile(scope) && !ts.isModuleBlock(scope)) {
        // var shadows outer constants throughout the function or static block.
        if (
          ts.isBlock(scope) &&
          (lexical || ts.isFunctionLike(scope.parent) || ts.isClassStaticBlockDeclaration(scope.parent))
        )
          break;
        if (
          lexical &&
          (ts.isCaseBlock(scope) ||
            ts.isForOfStatement(scope) ||
            ts.isForStatement(scope) ||
            ts.isForInStatement(scope))
        )
          break;
        scope = scope.parent;
      }
      declare(scope, node.name, node.parent.flags & ts.NodeFlags.Const ? node.initializer : undefined);
    });
    function resolve(node) {
      const seen = new Set();
      node = unwrap(node);
      while (node && ts.isIdentifier(node) && !seen.has(node)) {
        seen.add(node);
        let scope = node.parent;
        while (scope && !bindings.get(scope)?.has(node.text)) scope = scope.parent;
        const next = bindings.get(scope)?.get(node.text);
        if (!next) break;
        node = unwrap(next);
      }
      return node;
    }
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
    function dictionary(ns, lang, node, isFile = false) {
      const record = {
        ns,
        lang,
        isFile,
        ...location(node),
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
        if (stack.has(target)) throw Error(file + ": circular dictionary");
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
        const ns = namespace(first);
        if (third && literal(second)) dictionary(ns, literal(second), third);
        else if (third || !object(second, (lang, dict) => dictionary(ns, lang, dict))) {
          unknown.push({ ...location(second), key: second.getText().slice(0, 60), ns });
        }
        return;
      }
      const fn = resolve(callee);
      const bound = ts.isCallExpression(fn) && localeMethod(fn.expression, "bind");
      if (
        !first ||
        !(
          bound ||
          (observe && ts.isPropertyAccessExpression(callee) && callee.getText() === "store.t") ||
          (ts.isIdentifier(fn) && fn.text === "t") ||
          (ts.isIdentifier(callee) && callee.text === "t")
        )
      )
        return;
      const params = resolve(second);
      let args = !second
        ? []
        : ts.isObjectLiteralExpression(params) &&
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
        ns: bound ? namespace(fn.arguments[0]) : null,
        key: literal(first),
        expression: first.getText(),
        args,
      });
      observe?.(calls.at(-1), node);
    });
  }
  return { records, calls, unknown };
}
