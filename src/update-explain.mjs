import { join } from "node:path";
import ts from "typescript";
import { projectFiles } from "./extract.mjs";
import { readOptionalFile } from "./check-file.mjs";
import { location, walk, unwrap, isSource } from "./modules.mjs";
import { runtimePath } from "./features.mjs";
import { owner } from "./ownership.mjs";

// Identify source locations only. A literal tag does not establish reachability.
function scanSelects(dir) {
  const sites = [];
  const incomplete = [];
  try {
    for (const file of projectFiles(dir)) {
      if (!isSource(file)) continue;
      try {
        const text = readOptionalFile(join(dir, file), 2 * 1024 * 1024);
        if (text === undefined) {
          incomplete.push(file);
          continue;
        }
        const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
        if ("parseDiagnostics" in source && Array.isArray(source.parseDiagnostics) &&
            source.parseDiagnostics.length) {
          incomplete.push(file);
          continue;
        }
        walk(source, (node) => {
          if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
            if (ts.isIdentifier(node.tagName) && node.tagName.text === "select")
              sites.push({ ...location(node), kind: "native" });
          } else if (ts.isCallExpression(node)) {
            const callee = unwrap(node.expression);
            const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
            if (!ts.isIdentifier(name)) return;
            if (name.text === "renderSelect") {
              sites.push({ ...location(node), kind: "manual" });
            } else if (["createElement", "h"].includes(name.text) && node.arguments.length) {
              const tag = unwrap(node.arguments[0]);
              if (ts.isStringLiteralLike(tag) && tag.text === "select")
                sites.push({ ...location(node), kind: "native" });
            }
          }
        });
      } catch {
        incomplete.push(file);
      }
    }
  } catch {
    incomplete.push(".");
  }
  return { sites, incomplete };
}

export function explainUpdate({ dir, version, changes, blocked }, generations) {
  const modules = [];
  const coverage = { replace: "after-rebuild", keep: "in-vendor" };
  for (const { feature, file, status, from } of changes) {
    if (owner(file) !== "vendor") continue;
    const { generatedBy, persistent } = generations.get(feature);
    const controls = [];
    if (file === runtimePath(feature)) {
      controls.push("LanguagePicker");
      if (persistent) controls.push("Field(select)");
    }
    let action = "manual";
    if (status === "update") action = blocked ? "blocked" : "replace";
    if (status === "unchanged") action = "keep";
    modules.push({
      feature, file, generatedBy, from: from ?? null, status, action, controls,
      nativeOptionColors: controls.length ? (coverage[action] ?? "unconfirmed") : null,
    });
  }
  return {
    target: version, modules, ...scanSelects(dir),
    manualReview: "Check custom renderers, direct imports and dynamic controls manually.",
  };
}

export function formatExplanation({ target, modules, sites, incomplete, manualReview }) {
  const lines = ["Update impact — target " + target];
  for (const entry of modules) {
    const { file, generatedBy, from, action, controls } = entry;
    lines.push("  " + file + " — generated " + (generatedBy ?? "unknown") +
      ", last installed " + (from ?? "unknown") + " → " + target + " · " + action);
    if (controls.length)
      lines.push("    Native option colors (" + entry.nativeOptionColors + "): " + controls.join(", "));
  }
  if (!modules.length) lines.push("  No managed vendor modules found.");
  for (const site of sites)
    lines.push("  " + site.file + ":" + site.line + ":" + site.column +
      (site.kind === "native" ? " · native select" : " · renderSelect call") + " · manual review");
  for (const file of incomplete) lines.push("  " + file + " · scan incomplete · manual review");
  lines.push("Only verified vendor replacements affect bundled controls after a rebuild. " +
    manualReview);
  return lines.join("\n");
}
