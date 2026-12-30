import ts from "typescript";
import { posix } from "node:path";

export const skip = new Set([
  "node_modules",
  "dist",
  "lib",
  "build",
  "coverage",
  "test",
  "tests",
  "vendor",
]);
export const isSource = (file) =>
  /\.[cm]?[jt]sx?$/.test(file) && !/\.(d|test|spec)\.[cm]?[jt]sx?$/.test(file);
export function parseModule(path, source) {
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  if (ast["parseDiagnostics"].length) return;
  return ast;
}

export function location(node) {
  const source = node.getSourceFile();
  const pos = source.getLineAndCharacterOfPosition(node.getStart());
  return { file: source.fileName, line: pos.line + 1, column: pos.character + 1 };
}

export function walk(node, fn) {
  fn(node);
  ts.forEachChild(node, (child) => {
    walk(child, fn);
  });
}

export function unwrap(node) {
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

// A graph has one lifetime per scan. Only the caller supplies source files.
export function createGraph(load) {
  const modules = new Map(),
    edges = [],
    issues = new Map();
  const report = (node, reason) => {
    const at = location(node);
    issues.set(JSON.stringify([at, reason]), { ...at, reason });
  };
  function link(node) {
    const spec = node.text,
      from = node.getSourceFile().fileName;
    if (!/^\.{1,2}\//.test(spec)) {
      report(node, "external");
      return;
    }
    const file = posix.join(posix.dirname(from), spec);
    if (
      file.includes(":") ||
      file.includes("\\") ||
      file.split("/").some((part) => part.startsWith(".") || skip.has(part))
    ) {
      report(node, "outside-scope");
      return;
    }
    const paths = posix.extname(file)
      ? [file]
      : [".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts"].map((ext) => file + ext);
    const found = paths.filter(isSource).filter((path) => load(path));
    if (found.length !== 1) {
      report(node, found.length ? "ambiguous-module" : "unresolved-module");
      return;
    }
    edges.push({ ...location(node), target: found[0] });
    return found[0];
  }
  function index(source) {
    if (modules.has(source)) return modules.get(source);
    const exports = new Map();
    const add = (table, key, binding, node) => {
      if (table.has(key)) {
        report(node, "ambiguous-binding");
        table.set(key, { blocked: true });
      } else table.set(key, binding);
    };
    // Resolve only unambiguous lexical constants. A parameter shadows an outer key.
    const bindings = new Map();
    function declare(scope, name, value, extra = {}) {
      if (!ts.isIdentifier(name)) {
        for (const part of name.elements ?? [])
          if (part.name)
            declare(scope, part.name, undefined, {
              slotsSource:
                ts.isObjectBindingPattern(name) &&
                !part.initializer &&
                !part.dotDotDotToken &&
                (part.propertyName ?? part.name).text === "slots" &&
                ts.isVariableDeclaration(name.parent) &&
                name.parent.parent.flags & ts.NodeFlags.Const
                  ? name.parent.initializer
                  : undefined,
              translator:
                ts.isParameter(name.parent) &&
                ts.isObjectBindingPattern(name) &&
                (part.propertyName ?? part.name).text === "t",
            });
        return;
      }
      if (!bindings.has(scope)) bindings.set(scope, new Map());
      const table = bindings.get(scope);
      add(table, name.text, { value, ...extra }, name);
    }
    walk(source, (node) => {
      if (ts.isParameter(node)) declare(node.parent, node.name, undefined);
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
        report(node, "dynamic-import");
      if (ts.isFunctionDeclaration(node) && node.name) declare(node.parent, node.name, node);
      if (ts.isFunctionExpression(node) && node.name) declare(node, node.name, node);
      if (ts.isClassDeclaration(node) && node.name) declare(node.parent, node.name, undefined);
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
          (lexical ||
            ts.isFunctionLike(scope.parent) ||
            ts.isClassStaticBlockDeclaration(scope.parent))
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
      declare(
        scope,
        node.name,
        node.parent.flags & ts.NodeFlags.Const ? node.initializer : undefined,
      );
    });
    for (const stmt of source.statements) {
      if (ts.isImportDeclaration(stmt)) {
        const clause = stmt.importClause;
        if (clause?.isTypeOnly) continue;
        const target = link(stmt.moduleSpecifier);
        const bind = (local, key) =>
          declare(source, local, undefined, { target, key, site: stmt.moduleSpecifier });
        if (clause?.name) bind(clause.name, "default");
        const names = clause?.namedBindings;
        if (names && ts.isNamedImports(names)) {
          for (const part of names.elements)
            if (!part.isTypeOnly) bind(part.name, (part.propertyName ?? part.name).text);
        } else if (names && ts.isNamespaceImport(names)) bind(names.name, "*");
      } else if (ts.isExportDeclaration(stmt)) {
        if (stmt.isTypeOnly) continue;
        const target = stmt.moduleSpecifier && link(stmt.moduleSpecifier);
        if (!stmt.exportClause || !ts.isNamedExports(stmt.exportClause)) {
          report(stmt, "unsupported-export");
          continue;
        }
        for (const part of stmt.exportClause.elements) {
          if (part.isTypeOnly) continue;
          const local = part.propertyName ?? part.name;
          add(
            exports,
            part.name.text,
            stmt.moduleSpecifier
              ? { target, key: local.text, site: stmt.moduleSpecifier }
              : { value: local },
            part,
          );
        }
      } else if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
        add(exports, "default", { value: stmt.expression }, stmt);
      } else if (
        ts.canHaveModifiers(stmt) &&
        ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        if (ts.isVariableStatement(stmt)) {
          for (const d of stmt.declarationList.declarations)
            if (ts.isIdentifier(d.name)) add(exports, d.name.text, { value: d.name }, d);
        } else if (ts.isFunctionDeclaration(stmt)) {
          const key = stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
            ? "default"
            : stmt.name?.text;
          if (key) add(exports, key, { value: stmt }, stmt);
        }
      }
    }
    const info = { bindings, exports };
    modules.set(source, info);
    return info;
  }
  function lookup(node) {
    const { bindings } = index(node.getSourceFile());
    for (let p = node.parent; p; p = p.parent) {
      const local = bindings.get(p)?.get(node.text);
      if (local) return local;
    }
  }
  function trace(start, initial = undefined) {
    const via = [],
      seen = new Set();
    let node = unwrap(start),
      binding;
    while (node) {
      let name;
      if (initial) {
        binding = initial;
        initial = undefined;
      } else if (ts.isIdentifier(node)) binding = lookup(node);
      else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
        binding = lookup(node.expression);
        if (binding?.key !== "*") break;
        name = node.name.text;
      } else break;
      while (binding?.site) {
        if (!binding.target) return { via, external: binding.site.text, symbol: binding.key };
        if (seen.has(binding)) {
          report(binding.site, "cycle");
          return { via };
        }
        seen.add(binding);
        via.push({ ...location(binding.site), target: binding.target });
        const next = index(load(binding.target)).exports.get(name ?? binding.key);
        if (!next) {
          report(binding.site, "unresolved-export");
          return { via };
        }
        binding = next;
        name = undefined;
      }
      if (binding?.blocked) return { via };
      if (!binding && via.length && ts.isIdentifier(node)) {
        report(node, "unresolved-export");
        return { via };
      }
      if (!binding?.value) break;
      if (seen.has(binding)) {
        report(node, "cycle");
        return { via };
      }
      seen.add(binding);
      node = unwrap(binding.value);
    }
    return { node, via };
  }
  function exported(source, key) {
    const binding = index(source).exports.get(key);
    return binding ? trace(source, binding) : { via: [], node: undefined };
  }
  const mutations = new Map();
  function writes(source) {
    if (!mutations.has(source)) {
      const targets = new Set();
      walk(source, (node) => {
        const target = mutationRoot(node, { resolve: (n) => trace(n).node });
        if (target) targets.add(ts.isIdentifier(target) ? lookup(target) : target);
      });
      mutations.set(source, targets);
    }
    return mutations.get(source);
  }
  return {
    index,
    writes,
    trace,
    lookup,
    load,
    exported,
    resolve: (node) => trace(node).node,
    report,
    edges,
    issues,
  };
}

// Resolve the receiver of a write through property access and local const aliases.
export function mutationRoot(node, graph) {
  let target;
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  )
    target = node.left;
  else if (ts.isDeleteExpression(node)) target = node.expression;
  else if (
    ts.isPostfixUnaryExpression(node) ||
    (ts.isPrefixUnaryExpression(node) &&
      [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator))
  )
    target = node.operand;
  else if (ts.isCallExpression(node)) {
    const callee = unwrap(node.expression);
    const name = ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : ts.isElementAccessExpression(callee) && ts.isStringLiteral(callee.argumentExpression)
        ? callee.argumentExpression.text
        : null;
    if (!name) return;
    const receiver = callee.expression;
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
      target = receiver;
    if (
      receiver.getText() === "Object" &&
      ["assign", "defineProperty", "defineProperties"].includes(name)
    )
      target = node.arguments[0];
    if (
      receiver.getText() === "Reflect" &&
      ["set", "defineProperty", "deleteProperty"].includes(name)
    )
      target = node.arguments[0];
  }
  if (!target) return;
  const visited = new Set();
  while (target && !visited.has(target)) {
    visited.add(target);
    const resolved = graph.resolve(target);
    if (!resolved) return;
    if (ts.isPropertyAccessExpression(resolved) || ts.isElementAccessExpression(resolved))
      target = resolved.expression;
    else return resolved;
  }
}
