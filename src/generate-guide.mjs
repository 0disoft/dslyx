import { posix } from "node:path";
import ts from "typescript";
import { location, walk } from "./modules.mjs";

const generated = "dslyx/surfaces.mjs";

function explicitModules({ pkg, read }) {
  const script = "scripts/build-client.mjs";
  if (
    typeof pkg.scripts?.build !== "string" ||
    !/(?:^|[;&|]\s*)node\s+(?:\.\/)?scripts\/build-client\.mjs(?:\s|$)/.test(pkg.scripts.build)
  )
    return;
  const source = read(script);
  if (!source) return;
  const ast = ts.createSourceFile(script, source, ts.ScriptTarget.Latest, true);
  if (ast["parseDiagnostics"].length) return;
  const list = ast.statements
    .filter(ts.isVariableStatement)
    .flatMap((s) => s.declarationList.declarations)
    .find((d) => d.name.getText() === "moduleNames");
  if (!list?.initializer || !ts.isArrayLiteralExpression(list.initializer)) return;
  let mapped = false;
  walk(ast, (n) => {
    if (ts.isCallExpression(n) && n.expression.getText() === "moduleNames.map") mapped = true;
  });
  if (mapped) return script + ":" + location(list).line;
}

function imports(ast, path) {
  let react, named, mount;
  for (const stmt of ast.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const clause = stmt.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const bindings = clause.namedBindings;
    const module = stmt.moduleSpecifier.text;
    if (module === "react") {
      if (clause.name) react = clause.name.text;
      else if (bindings && ts.isNamespaceImport(bindings)) react = bindings.name.text;
      else if (bindings && ts.isNamedImports(bindings)) {
        const runtime = bindings.elements.find(
          (e) => !e.isTypeOnly && (e.propertyName ?? e.name).text === "default",
        );
        if (runtime) react = runtime.name.text;
        else named = stmt;
      }
    } else if (
      module.startsWith(".") &&
      posix.normalize(module) === posix.normalize(path) &&
      bindings
    ) {
      if (ts.isNamespaceImport(bindings)) mount = bindings.name.text + ".mountSurfaces";
      else
        for (const el of bindings.elements)
          if (!el.isTypeOnly && (el.propertyName ?? el.name).text === "mountSurfaces")
            mount = el.name.text;
    }
  }
  return { react, named, mount };
}

function factoryReact(factory) {
  for (const stmt of factory.body.statements) {
    if (!ts.isVariableStatement(stmt) || !(stmt.declarationList.flags & ts.NodeFlags.Const))
      continue;
    for (const d of stmt.declarationList.declarations) {
      const init = d.initializer;
      if (
        init &&
        ts.isCallExpression(init) &&
        init.expression.getText() === "require" &&
        init.arguments.length === 1 &&
        ts.isStringLiteral(init.arguments[0]) &&
        init.arguments[0].text === "react"
      ) {
        if (ts.isIdentifier(d.name)) return d.name.text;
      }
    }
  }
}

// Only suggest edits at a single resolved apply body. No project imports are executed.
export function connectionGuide(project) {
  const result = analyzeConnection(project);
  return Array.isArray(result) ? { next: result, site: null } : result;
}

function analyzeConnection(project) {
  const { entry, files, info } = project;
  const site = info?.applySite();
  const apply = site?.apply;
  const manual = (reason) => [
    "Review manually: " + reason,
    "Check " + [...files, "package.json", generated].join(", ") + ".",
  ];
  if (
    !entry ||
    !apply?.body ||
    !ts.isBlock(apply.body) ||
    !info.ctx ||
    !ts.isIdentifier(apply.parameters[0].name)
  )
    return manual("identify the client entry and apply context.");
  const ast = apply.getSourceFile();
  const file = ast.fileName;
  const where = file + ":" + location(apply).line;
  const ctx = info.ctx;
  const factory = ts.findAncestor(
    apply,
    (n) => ts.isMethodDeclaration(n) && n.name.getText() === "factory",
  );
  if (
    factory &&
    (!ts.isMethodDeclaration(factory) || factory.parameters[0]?.name.getText() !== "require")
  )
    return manual("confirm the host React binding at " + where + ".");
  const raw = factory && !ts.isExternalModule(ast);
  const rel = posix.relative(posix.dirname(file), generated);
  const path = rel.startsWith(".") ? rel : "./" + rel;
  const { react, named, mount } = imports(ast, path);
  const runtime = react ?? (factory && factoryReact(factory));
  const next = ["Client entry: " + entry + " · apply at " + where];
  const local = (name, owner = ast) => {
    for (let scope = apply.body; scope && scope !== owner; scope = scope.parent) {
      if (site.scopes.get(scope)?.has(name)) return true;
    }
    return false;
  };
  const binding = runtime ?? "React";
  const call = mount ?? "mountSurfaces";
  const names = new Set(site.scopes.get(ast)?.keys());
  // Type-only imports also occupy names but are deliberately absent from the runtime graph.
  for (const statement of ast.statements) {
    if (ts.isImportDeclaration(statement) && statement.importClause)
      walk(statement.importClause, (n) => {
        if (ts.isIdentifier(n)) names.add(n.text);
      });
  }
  if (
    local(binding, !react && runtime && factory && ts.isMethodDeclaration(factory) ? factory.body : ast) ||
    local(call.split(".")[0]) ||
    (!runtime && names.has(binding)) ||
    (!mount && names.has(call))
  )
    return manual("check existing or shadowed bindings at " + where + ".");
  if (raw) {
    next.push(
      "Bundle " +
        generated +
        " and its TSX imports into the loader at " +
        file +
        " before shipping. Do not paste an ESM import into this script.",
    );
    next.push(
      runtime
        ? "Reuse the factory React binding " + runtime + "."
        : "Keep the full host React object from the factory before destructuring its helpers.",
    );
    next.push(
      "Check access to slots and wire mountSurfaces once inside apply at " +
        where +
        " after bundling.",
    );
    return next;
  }
  if (!ts.isExternalModule(ast)) return manual("confirm the module format at " + where + ".");
  const builder = explicitModules(project);
  const bundle = builder
    ? [
        `Before mounting, update ${builder} (moduleNames). Bundle ${generated} and its TSX views for the custom loader. A source import alone is insufficient.`,
      ]
    : [];
  if (mount) {
    let called = false;
    walk(apply.body, (n) => {
      if (ts.isCallExpression(n) && n.expression.getText() === mount) called = true;
    });
    if (called)
      return [
        ...next,
        "Existing " + mount + " call found. Check its arguments and avoid registering twice.",
        ...bundle,
      ];
    next.push("Reuse the existing " + mount + " import.");
  } else
    next.push(
      (builder ? "Source reference after loader setup: " : "") +
        'import { mountSurfaces } from "' +
        path +
        '";',
    );
  if (runtime) next.push("Reuse " + binding + " as the React runtime.");
  else if (named)
    next.push(
      "Extend the existing React import at " +
        file +
        ":" +
        location(named).line +
        " with a default binding: import React, " +
        named.importClause.namedBindings.getText() +
        ' from "react";',
    );
  else next.push('import * as React from "react";');
  next.push(...bundle);
  if (!info.services?.includes("slots"))
    next.push("Check the client inject declaration and include slots.");
  next.push(
    "Inside apply at " + where + ", call once: " + call + "(" + ctx + ", " + binding + ");",
  );
  return {
    next,
    site:
      builder ||
      info.uncertain ||
      entry !== file ||
      !info.services?.includes("slots") ||
      apply.asteriskToken ||
      (factory && !runtime)
        ? null
        : { ast, body: apply.body, runtime, named, binding, path, mount, ctx, call },
  };
}
