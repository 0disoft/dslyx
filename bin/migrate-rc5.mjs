// Print a reviewable definition. Never import project code or modify the source tree.
import ts from "typescript";
import { resolve } from "node:path";
import { safePath } from "../src/project-files.mjs";
import { parseProjectJson, readOptionalFile } from "../src/check-file.mjs";
import { digest } from "../src/ownership.mjs";
import { validateCategories } from "../src/starter.mjs";
import { clientSource } from "../templates/client.mjs";

/** @returns {never} */
function stop(reason) {
  throw Error(reason + ". Map the project manually using docs/migration-1.ko.md");
}

function literal(node) {
  if (ts.isParenthesizedExpression(node)) return literal(node.expression);
  if (ts.isStringLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  )
    return -Number(node.operand.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  if (ts.isObjectLiteralExpression(node)) {
    const value = Object.create(null);
    for (const prop of node.properties) {
      if (
        !ts.isPropertyAssignment(prop) ||
        !(ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) ||
        Object.hasOwn(value, prop.name.text) ||
        prop.name.text === "__proto__"
      )
        return stop("Dynamic or duplicate property");
      value[prop.name.text] = literal(prop.initializer);
    }
    return value;
  }
  return stop("Dynamic definition");
}

export function migrate(directory) {
  const dir = resolve(directory);
  const read = (path) => readOptionalFile(safePath(dir, path)) ?? stop("Missing " + path);
  const meta = parseProjectJson(read(".dslyx/settings.json"), ".dslyx/settings.json");
  if (
    meta.format !== 1 ||
    meta.feature !== "settings" ||
    meta.persistent !== true ||
    meta.generatedBy !== "0.1.0-rc.5"
  )
    stop("Expected RC5 persistent settings");
  for (const path of [
    "client.mjs",
    "index.js",
    "cordis.patch.yml",
    "dslyx/settings.mjs",
    "dslyx/vendor/settings.mjs",
    "dslyx/vendor/schema.mjs",
    "dslyx/vendor/contract.d.mts",
  ]) {
    if (meta.files?.[path]?.sha256 !== digest(read(path))) stop("Review changes in " + path);
  }
  const { name } = parseProjectJson(read("package.json"), "package.json");
  if (
    read("client.mjs") !== clientSource(name, "settings", true) ||
    read("cordis.patch.yml") !== "- insert:\n    - id: " + name + "\n      name: " + name + "\n"
  )
    stop("Screen and storage namespace require review");
  const source = read("dslyx/definition.mjs");
  const ast = ts.createSourceFile(
    "definition.mjs",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const [first, check, last] = ast.statements;
  if (
    ast.statements.length !== 3 ||
    !ts.isExpressionStatement(check) ||
    check.expression.getText() !== "(categories)" ||
    ts.transpileModule(source, {
      fileName: "definition.mjs",
      reportDiagnostics: true,
      compilerOptions: { allowJs: true, target: ts.ScriptTarget.ESNext },
    }).diagnostics?.length
  )
    stop("Unexpected RC5 module");
  function data(statement, name) {
    if (
      !ts.isVariableStatement(statement) ||
      statement.declarationList.declarations.length !== 1 ||
      !statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ||
      !(statement.declarationList.flags & ts.NodeFlags.Const)
    )
      return stop("Expected export const " + name);
    const declaration = statement.declarationList.declarations[0];
    if (declaration.name.getText() !== name || !declaration.initializer)
      return stop("Expected " + name);
    return declaration.initializer;
  }
  const node = data(first, "categories");
  literal(data(last, "messages"));
  const categories = literal(node);
  for (const group of categories) {
    for (const field of group.items) {
      if (field.binding !== undefined) stop("Existing storage binding");
      field.binding = { key: field.id, path: [field.id] };
    }
    for (const entry of [group, ...group.items]) {
      if (entry.when !== undefined) entry.when = { key: entry.when };
    }
  }
  validateCategories(categories);
  return (
    source
      .slice(0, node.getStart())
      .replace("IDs are persisted storage keys.", "Binding paths are literal storage segments.") +
    "(" +
    JSON.stringify(categories, null, 2) +
    ")" +
    source.slice(node.end)
  );
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw Error("Usage: node bin/migrate-rc5.mjs <RC5 project>");
    process.stdout.write(migrate(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
