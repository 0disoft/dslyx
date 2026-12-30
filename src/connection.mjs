import { settingsPlugin, requiresSettingsPlugin } from "./settings-injection.mjs";
import { parseModule } from "./modules.mjs";
import { parseProjectJson } from "./check-file.mjs";
import ts from "typescript";
import { createTwoFilesPatch } from "diff";
import { digest, isDigest } from "./ownership.mjs";

export const receipt = ".dslyx/connection.json";
const manifest = "package.json";

// Only accept builds that already bundle the selected client and its imports.
function buildSource({ pkg, read, entry, kit, config }) {
  const script = pkg.scripts?.build;
  if (kit && script === "tsdown" && pkg.exports?.["./client"] === "./lib/client.js") return config;
  if (typeof script !== "string") return;
  const match = /(?:^|&&\s*)node\s+(?:\.\/)?(build\.mjs|scripts\/client\.mjs)\s*$/.exec(script);
  if (!match) return;
  const source = read(match[1]);
  if (!source) return;
  const ast = parseModule(match[1], source);
  if (!ast) return;
  const imported = ast.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === "esbuild" &&
      s.importClause?.namedBindings &&
      ts.isNamedImports(s.importClause.namedBindings) &&
      s.importClause.namedBindings.elements.some((b) => !b.propertyName && b.name.text === "build"),
  );
  if (!imported) return;
  for (const s of ast.statements) {
    if (!ts.isExpressionStatement(s) || !ts.isAwaitExpression(s.expression)) continue;
    const call = s.expression.expression;
    if (!ts.isCallExpression(call) || call.expression.getText() !== "build") continue;
    const options = call.arguments[0];
    if (
      !options ||
      !ts.isObjectLiteralExpression(options) ||
      options.properties.some(
        (p) => !ts.isPropertyAssignment(p) || ts.isComputedPropertyName(p.name),
      )
    )
      continue;
    const props = new Map(
      options.properties.map((p) => [
        p.name.getText(),
        ts.isPropertyAssignment(p) && p.initializer,
      ]),
    );
    const points = props.get("entryPoints"),
      output = props.get("outfile");
    if (
      props.size === options.properties.length &&
      props.get("bundle")?.kind === ts.SyntaxKind.TrueKeyword &&
      points &&
      ts.isArrayLiteralExpression(points) &&
      points.elements.length === 1 &&
      ts.isStringLiteral(points.elements[0]) &&
      points.elements[0].text === entry &&
      output &&
      ts.isStringLiteral(output) &&
      "./" + output.text === pkg.exports?.["./client"]
    )
      return source;
  }
}

function manifestEdits(text, needsSettings) {
  const statement = ts.createSourceFile(
    manifest,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JSON,
  ).statements[0];
  if (!statement || !ts.isExpressionStatement(statement))
    throw Error("Invalid package.json object.");
  const root = statement.expression;
  const edits = [];
  function member(obj, key, initial) {
    if (!ts.isObjectLiteralExpression(obj))
      throw Error("Expected an object for " + key + " in package.json.");
    const props = obj.properties.filter(
      (p) => ts.isPropertyAssignment(p) && ts.isStringLiteral(p.name) && p.name.text === key,
    );
    if (props.length > 1) throw Error("Duplicate " + key + " in package.json.");
    const prop = props[0];
    if (prop && ts.isPropertyAssignment(prop)) return prop.initializer;
    const end = obj.properties.at(-1)?.end ?? obj.getStart() + 1;
    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    const indent =
      obj.properties.length && obj.getText().includes("\n")
        ? newline +
          text
            .slice(
              text.lastIndexOf("\n", obj.properties[0].getStart()) + 1,
              obj.properties[0].getStart(),
            )
            .match(/^\s*/)[0]
        : " ";
    edits.push({
      at: end,
      text:
        (obj.properties.length ? "," : "") +
        indent +
        JSON.stringify(key) +
        ": " +
        JSON.stringify(initial),
    });
  }
  const dslyx = member(root, "dslyx", { surfaces: true });
  if (dslyx) {
    const value = member(dslyx, "surfaces", true);
    if (value && value.kind !== ts.SyntaxKind.TrueKeyword)
      throw Error("Review the explicit dslyx.surfaces opt-out in package.json.");
  }
  if (needsSettings) {
    const dsh = member(root, "dsh", { client: { inject: [settingsPlugin] } });
    const client = dsh && member(dsh, "client", { inject: [settingsPlugin] });
    const inject = client && member(client, "inject", [settingsPlugin]);
    if (inject) {
      if (!ts.isArrayLiteralExpression(inject) || !inject.elements.every(ts.isStringLiteral))
        throw Error("Expected a string array for dsh.client.inject.");
      if (!inject.elements.some((e) => ts.isStringLiteral(e) && e.text === settingsPlugin))
        edits.push({
          at: inject.elements.at(-1)?.end ?? inject.getStart() + 1,
          text: (inject.elements.length ? ", " : "") + JSON.stringify(settingsPlugin),
        });
    }
  }
  return edits;
}

function clientEdits({ ast, body, runtime, named, binding, path, mount, ctx, call }) {
  const text = ast.text;
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const edits = [];
  const imports = [];
  if (!mount) imports.push("import { mountSurfaces } from " + JSON.stringify(path) + ";");
  if (!runtime && named)
    edits.push({ at: named.importClause.namedBindings.getStart(), text: binding + ", " });
  else if (!runtime) imports.push('import * as React from "react";');
  if (imports.length) {
    const first = ast.statements.find(
      (s) => !ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression),
    );
    if (!first) throw Error("Cannot locate a module insertion point.");
    edits.push({ at: first.getStart(), text: imports.join(nl) + nl });
  }
  let at = body.getStart() + 1;
  for (const s of body.statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) break;
    at = s.end;
  }
  const start = body.getStart();
  const first = body.statements[0]?.getStart();
  const indentAt = (index) =>
    text.slice(text.lastIndexOf("\n", index - 1) + 1, index).match(/^[ \t]*/)[0];
  const indentation =
    first && text.slice(start, first).includes("\n") ? indentAt(first) : indentAt(start) + "  ";
  edits.push({
    at,
    text:
      nl +
      indentation +
      call +
      "(" +
      ctx +
      ", " +
      binding +
      ");" +
      (/^[ \t]*\r?\n/.test(text.slice(at)) ? "" : nl),
  });
  return edits;
}

function edit(text, inserts, reverse) {
  const ordered = [...inserts].sort((a, b) => b.at - a.at);
  // Two new manifest members can share an offset. Undo in exact reverse order.
  if (reverse) ordered.reverse();
  for (const { at, text: part } of ordered) {
    if (
      !Number.isSafeInteger(at) ||
      at < 0 ||
      at > text.length ||
      typeof part !== "string" ||
      !part ||
      (reverse && !text.startsWith(part, at))
    )
      throw Error("Invalid connection insertion.");
    text = text.slice(0, at) + (reverse ? "" : part) + text.slice(at + (reverse ? part.length : 0));
  }
  return text;
}

export function connectionChanges(project, site, surfaces, saved, rollback, created) {
  const { entry, read } = project;
  const build = entry && buildSource(project);
  if (!entry || (!rollback && !build) || (!saved && (!site || !surfaces.length || rollback)))
    return;
  const files = {},
    changes = [],
    patches = [];
  let data;
  if (saved) {
    data = parseProjectJson(saved, receipt);
    if (
      data.format !== 1 ||
      data.entry !== entry ||
      typeof data.created !== "boolean" ||
      !Array.isArray(data.edits) ||
      data.edits.length !== 2
    )
      throw Error("Invalid connection receipt.");
  } else {
    const client = read(entry);
    if (client !== site.ast.text) throw Error("Client changed during planning.");
    const originalManifest = read(manifest);
    const edits = [
      clientEdits(site),
      manifestEdits(originalManifest, requiresSettingsPlugin(surfaces)),
    ];
    data = {
      format: 1,
      entry,
      created,
      edits: edits.map((inserts, i) => {
        const original = i ? originalManifest : client;
        return { before: digest(original), after: digest(edit(original, inserts, false)), inserts };
      }),
    };
  }
  for (const [i, file] of [entry, manifest].entries()) {
    const { before, after, inserts } = data.edits[i];
    const original = read(file);
    const expected = digest(original);
    if (
      !isDigest(before) ||
      !isDigest(after) ||
      !Array.isArray(inserts) ||
      expected !== (saved ? after : before)
    )
      throw Error("Connection source changed. Review manually: " + file);
    if (before === after || (saved && !rollback)) continue;
    const updated = edit(original, inserts, rollback);
    if (digest(updated) !== (rollback ? before : after))
      throw Error("Invalid connection receipt for " + file);
    files[file] = updated;
    changes.push({ file, status: "replace", expected });
    patches.push(createTwoFilesPatch("a/" + file, "b/" + file, original, updated));
  }
  if (!saved) files[receipt] = JSON.stringify(data, null, 2) + "\n";
  if (!saved || rollback)
    changes.push({
      file: receipt,
      status: rollback ? "remove" : "create",
      expected: saved ? digest(saved) : undefined,
    });
  return { files, changes, patches, created: data.created, build: build && digest(build), data };
}
