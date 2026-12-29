import { isDeepStrictEqual } from "node:util";
import { stageChanges } from "./stage-changes.mjs";
import { parseProjectJson, readOptionalFile } from "./check-file.mjs";

function diagnostics(stages) {
  if (!Array.isArray(stages)) throw Error("Expected verify stages in the baseline.");
  for (const stage of stages) {
    if (
      typeof stage?.id !== "string" ||
      typeof stage.required !== "boolean" ||
      !["pass", "fail", "unknown", "skipped"].includes(stage.status) ||
      (stage.required && stage.status === "skipped")
    )
      throw Error("Invalid stage in the baseline.");
  }
  const checks = stages.filter((s) => s?.id === "check");
  if (checks.length !== 1 || !checks[0].required) throw Error("Expected one required check stage.");
  const { status, evidence } = checks[0];
  if (status === "unknown") return null;
  const rows = evidence?.diagnostics;
  if (!Array.isArray(rows)) throw Error("Missing check diagnostics in the baseline.");
  let errors = 0;
  for (const row of rows) {
    if (
      !row ||
      !["error", "warning"].includes(row.severity) ||
      ![row.file, row.code].every((s) => typeof s === "string" && s.length) ||
      ![row.namespace, row.locale, row.key].every((s) => s === null || typeof s === "string") ||
      ![row.line, row.column].every((v) => Number.isSafeInteger(v) && v > 0)
    )
      throw Error("Invalid check diagnostic in the baseline.");
    if (row.severity === "error") errors++;
  }
  if (
    errors !== evidence.errors ||
    rows.length - errors !== evidence.warnings ||
    status !== (errors ? "fail" : "pass")
  )
    throw Error("Inconsistent check counts or status in the baseline.");
  return rows;
}

function changes(before, after) {
  const groups = new Map();
  function add(rows, side) {
    for (const { file, code, severity, namespace, locale, key, line, column } of rows) {
      const identity = { file, code, severity, namespace, locale, key };
      const id = JSON.stringify(identity);
      if (!groups.has(id)) groups.set(id, { ...identity, before: [], after: [] });
      groups.get(id)[side].push({ line, column });
    }
  }
  add(before, "before");
  add(after, "after");
  const counts = {
    error: { existing: 0, added: 0, resolved: 0 },
    warning: { existing: 0, added: 0, resolved: 0 },
  };
  for (const group of groups.values()) {
    const existing = Math.min(group.before.length, group.after.length);
    group.existing = existing;
    group.added = group.after.length - existing;
    group.resolved = group.before.length - existing;
    const total = counts[group.severity];
    total.existing += existing;
    total.added += group.added;
    total.resolved += group.resolved;
  }
  return { counts, groups: [...groups.values()] };
}

export function compareReport(file, current, detailed = false) {
  const text = readOptionalFile(file);
  if (!text) throw Error("Expected a regular, non-empty verify baseline: " + file);
  const baseline = parseProjectJson(text, file);
  const defer = (reason) => ({
    status: "unknown",
    summary: reason,
    evidence: { reason, ...(detailed && { stageChanges: { status: "incomparable", reason } }) },
  });
  if (!Number.isInteger(baseline?.schemaVersion)) throw Error("Expected a verify report.");
  if (baseline.schemaVersion !== current.schemaVersion) return defer("schema-version-mismatch");
  if (baseline.toolVersion !== current.toolVersion) return defer("tool-version-mismatch");
  const comparable = (scope) =>
    detailed && Array.isArray(scope?.replay)
      ? { ...scope, replay: [...scope.replay].sort() }
      : scope;
  if (!isDeepStrictEqual(comparable(baseline.scope), comparable(current.scope)))
    return defer("scope-mismatch");
  const before = diagnostics(baseline.stages);
  const after = diagnostics(current.stages);
  if (!before || !after) return defer("check-unavailable");
  const scope = (stages) =>
    stages.filter((s) => s.id !== "comparison").map((s) => [s.id, s.required]);
  if (!isDeepStrictEqual(scope(baseline.stages), scope(current.stages)))
    return defer("scope-mismatch");
  const pending = (stages) =>
    stages
      .filter((s) => s.id !== "comparison" && s.required && s.status === "unknown")
      .map((s) => s.id);
  const unknown = { before: pending(baseline.stages), after: pending(current.stages) };
  const { counts, groups } = changes(before, after);
  const unresolved = unknown.before.length || unknown.after.length;
  const summary = Object.entries(counts).map(
    ([level, n]) =>
      level + "s: " + n.existing + " existing, " + n.added + " added, " + n.resolved + " resolved",
  );
  if (unresolved)
    summary.push("unknown: " + [...new Set([...unknown.before, ...unknown.after])].join(", "));
  const extra = detailed ? { stageChanges: stageChanges(baseline, current) } : {};
  return {
    status: counts.error.added ? "fail" : unresolved ? "unknown" : "pass",
    summary: summary.join(" · "),
    evidence: { counts, groups, unknown, ...extra },
  };
}
