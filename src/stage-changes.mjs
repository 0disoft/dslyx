import { digest, isDigest } from "./ownership.mjs";

function requireValid(condition) {
  if (!condition) throw Error("Invalid stage comparison evidence. Regenerate the verify baseline.");
}
function relative(file) {
  requireValid(
    typeof file === "string" && file.length && !/^(?:[a-z]:|[/\\])|[\x00-\x1f]/i.test(file),
  );
  const path = file.replaceAll("\\", "/");
  requireValid(!path.split("/").includes(".."));
  return path;
}
function code(value) {
  requireValid(typeof value === "string" && /^[a-z][a-z0-9-]*$/.test(value));
  return value;
}
function target(id) {
  requireValid(typeof id === "string" && id.length);
  return /^[a-z0-9_.-]+$/i.test(id) ? id : digest(id);
}

function failures(stage) {
  const { id, status, evidence: e } = stage;
  requireValid(e && typeof e === "object");
  const failed = status === "fail";
  if (id === "check") {
    // compareReport already validates the check counts, severity and source positions.
    return e.diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => ({
        file: relative(d.file),
        code: code(d.code),
        target: digest(JSON.stringify([d.namespace, d.locale, d.key])),
      }));
  }
  if (id === "doctor") {
    requireValid(
      Array.isArray(e.issues) &&
        Array.isArray(e.diagnostics) &&
        e.issues.length === e.diagnostics.length &&
        failed === !!e.issues.length,
    );
    return e.diagnostics.flatMap((d) => {
      const identity = { file: relative(d.file), code: code(d.code) };
      if (!d.targets) return [identity];
      requireValid(Array.isArray(d.targets) && d.targets.length);
      return d.targets.map((id) => ({ ...identity, target: target(id) }));
    });
  }
  if (id === "generate") {
    if (typeof e.conflict === "string") {
      requireValid(failed);
      return [{ code: "duplicate-registration" }];
    }
    requireValid(Array.isArray(e.changes) && e.blocked === failed);
    const conflicts = e.changes.filter((c) => c.status === "conflict");
    requireValid(!!conflicts.length === failed);
    return conflicts.map((c) => ({ file: relative(c.file), code: "output-conflict" }));
  }
  if (id === "schema") {
    requireValid(isDigest(stage.basis) && Array.isArray(e.changes) && Array.isArray(e.review));
    const totals = { high: 0, inherited: 0, compatible: 0, display: 0 };
    for (const change of e.changes) {
      requireValid(Object.hasOwn(totals, change.risk));
      totals[change.risk]++;
    }
    for (const risk of Object.keys(totals)) requireValid(totals[risk] === e.counts?.[risk]);
    const rows = e.changes.filter((c) => c.risk === "high");
    requireValid(
      (e.status === "high") === failed &&
        failed === !!rows.length &&
        e.counts.review === e.review.length &&
        (failed || !e.review.length),
    );
    return rows.map((c) => {
      const field = c.after ?? c.before;
      requireValid(field || ["namespace-changed", "form-id-changed"].includes(c.code));
      return {
        file: "dslyx/definition.mjs",
        code: code(c.code),
        ...(field && { target: target(field.id) }),
      };
    });
  }
  if (id.startsWith("replay")) {
    requireValid(
      isDigest(stage.basis) &&
        isDigest(e.fingerprint) &&
        e.status === (failed ? "failed" : "passed") &&
        Number.isSafeInteger(failed ? e.step : e.steps) &&
        (failed ? e.step : e.steps) > 0,
    );
    return failed ? [{ code: code(e.reason), step: e.step, action: code(e.action) }] : [];
  }
  if (id === "connections") {
    requireValid(Array.isArray(e.slots));
    requireValid(e.slots.every((s) => ["pass", "fail", "unknown"].includes(s.status)));
    if (!failed) requireValid(e.slots.length && e.slots.every((s) => s.status === "pass"));
    const slots = e.slots.filter((s) => s.status === "fail");
    if (slots.length) {
      requireValid(failed);
      return slots.map((s) => ({
        file: relative(s.file),
        code: code(s.reason),
        target: target(s.id),
      }));
    }
  }
  if (id === "compat") {
    requireValid(Array.isArray(e.cells) && Array.isArray(e.analysis?.issues));
    requireValid(e.cells.every((c) => ["passed", "failed", "unverified"].includes(c.status)));
    if (!failed) requireValid(!e.analysis.issues.length && e.cells.every((c) => c.status === "passed"));
    if (failed) {
      const rows = e.analysis.issues.map((i) => ({
        code: code(i.code),
        target: target(i.id ?? i.service),
      }));
      e.cells.forEach((cell, index) => {
        if (cell.status === "failed")
          rows.push({ code: code(cell.reason ?? "host-failed"), target: "host-" + (index + 1) });
      });
      requireValid(rows.length);
      return rows;
    }
  }
  return failed ? [{ code: id + "-failed" }] : [];
}

function delta(before, after) {
  const groups = new Map();
  for (const [side, rows] of [
    ["before", before],
    ["after", after],
  ]) {
    for (const row of rows) {
      const id = JSON.stringify(row);
      if (!groups.has(id)) groups.set(id, { ...row, before: 0, after: 0 });
      groups.get(id)[side]++;
    }
  }
  const counts = { existing: 0, added: 0, resolved: 0 };
  for (const row of groups.values()) {
    row.existing = Math.min(row.before, row.after);
    row.added = row.after - row.existing;
    row.resolved = row.before - row.existing;
    for (const key of Object.keys(counts)) counts[key] += row[key];
  }
  return { counts, groups: [...groups.values()] };
}

// Match repeated --replay paths as a multiset. Never execute baseline commands.
function index(report) {
  const map = new Map();
  let i = 0;
  for (const stage of report.stages) {
    if (stage.id === "comparison") continue;
    let key = stage.id;
    if (key.startsWith("replay") && stage.required) {
      const path = report.scope.replay[i++];
      requireValid(path && stage.command?.[2] === path);
      key = "case:" + path;
    }
    if (stage.id === "compat" && stage.required && stage.status !== "unknown")
      requireValid(stage.evidence?.cells?.length === report.scope.host.length);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(stage);
  }
  requireValid(i === report.scope.replay.length);
  return map;
}

export function stageChanges(baseline, current) {
  const prior = index(baseline);
  const stages = [];
  for (const [key, entries] of index(current)) {
    for (const [i, next] of entries.entries()) {
      const old = prior.get(key)?.[i];
      requireValid(old);
      const row = { id: next.id, before: old.status, after: next.status };
      if (next.status === "skipped") {
        requireValid(old.status === "skipped" && old.evidence === null);
        stages.push({ ...row, status: "skipped" });
        continue;
      }
      if (old.status === "unknown" || next.status === "unknown") {
        stages.push({ ...row, status: "unknown" });
        continue;
      }
      const before = failures(old),
        after = failures(next);
      if (
        key === "compat" &&
        JSON.stringify(old.evidence.cells.map((c) => c.version)) !==
          JSON.stringify(next.evidence.cells.map((c) => c.version))
      ) {
        stages.push({ ...row, status: "incomparable", reason: "host-version-changed" });
        continue;
      }
      // A failure can mask an unobserved sibling in the aggregate stage status.
      if (
        (key === "compat" && [old, next].some((s) =>
          s.evidence.cells.some((c) => c.status === "unverified"))) ||
        (key === "connections" && [old, next].some((s) =>
          s.evidence.slots.some((slot) => slot.status === "unknown")))
      ) {
        stages.push({ ...row, status: "unknown" });
        continue;
      }
      if (
        old.basis !== next.basis ||
        (key.startsWith("case:") && old.evidence.fingerprint !== next.evidence.fingerprint)
      ) {
        stages.push({
          ...row,
          status: "incomparable",
          reason: key === "schema" ? "previous-changed" : "case-changed",
        });
        continue;
      }
      stages.push({
        ...row,
        status: "compared",
        ...(key.startsWith("case:") && { caseFingerprint: next.basis }),
        ...delta(before, after),
      });
    }
  }
  return {
    status: stages.some((s) => s.status === "unknown" || s.status === "incomparable")
      ? "partial"
      : "compared",
    stages,
  };
}
