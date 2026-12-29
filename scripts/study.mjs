import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { verifyCandidate } from "./candidate.mjs";
import { checks, desktopPassed } from "./evidence.mjs";
import inputs from "./study-inputs.json" with { type: "json" };

const projects = Object.keys(inputs)
  .filter((f) => f.endsWith(".before"))
  .map((f) => f.slice(0, -7));
const orders = [
  ["reuse", "kit", "dslyx"],
  ["kit", "dslyx", "reuse"],
  ["dslyx", "reuse", "kit"],
  ["reuse", "dslyx", "kit"],
  ["kit", "reuse", "dslyx"],
  ["dslyx", "kit", "reuse"],
];
const phases = ["connect", "second", "rename", "remove", "restore"];
const metrics = ["elapsedMs", "errors", "help", "edited", "generated", "buildMs"];
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));

function checkInputs(base) {
  for (const [name, hash] of Object.entries(inputs)) {
    const file = join(base, name);
    assert.equal(sha(file), hash, "Changed benchmark input: " + name);
    if (!name.endsWith(".before")) continue;
    for (const [, expected, path] of readFileSync(file, "utf8").matchAll(
      /^([a-f0-9]{64})  (.+)$/gm,
    )) {
      assert.equal(
        sha(join(base, "base", name.slice(0, -7), path)),
        expected,
        "Changed source: " + path,
      );
    }
  }
}

function schedule(index) {
  const order = orders[index % orders.length];
  const editor = index % 2 ? ["editor", "code"] : ["code", "editor"];
  const trial = (method, phase) => ({
    method,
    phase,
    status: "pending",
    elapsedMs: null,
    errors: null,
    help: null,
    edited: null,
    generated: null,
    buildMs: null,
  });
  return {
    project: projects[index % projects.length],
    developer: null,
    tasks: order.flatMap((method) => phases.map((phase) => trial(method, phase))),
    numeric: editor.map((method) => trial(method, "count")),
  };
}

export function template(candidate, count = 6) {
  assert.ok(
    Number.isSafeInteger(count) && count >= 5 && count <= 1000,
    "Expected 5..1000 assignments.",
  );
  const { commit, version, integrity } = candidate;
  return {
    format: 2,
    assignments: count,
    commit,
    version,
    integrity,
    inputs,
    participants: Array.from({ length: count }, (_, i) => schedule(i)),
  };
}

const number = (n) => Number.isSafeInteger(n) && n >= 0;
const paths = (items) =>
  Array.isArray(items) &&
  new Set(items).size === items.length &&
  items.every(
    (p) =>
      typeof p === "string" &&
      p.trim() &&
      !/^(?:[a-z]:|\/)/i.test(p) &&
      !p.includes("\\") &&
      !p.split("/").includes(".."),
  );

function validate(row, expected) {
  assert.equal(row.method, expected.method, "Method order changed");
  assert.equal(row.phase, expected.phase, "Task order changed");
  assert.ok(["pending", "complete", "failed", "abandoned"].includes(row.status), "Invalid outcome");
  if (row.status === "pending") {
    assert.ok(
      metrics.every((k) => row[k] === null),
      "Pending row has measurements",
    );
    return;
  }
  assert.ok(
    number(row.elapsedMs) && row.elapsedMs > 0 && number(row.errors) && number(row.help),
    "Invalid time or count",
  );
  assert.ok(paths(row.edited) && paths(row.generated), "Use distinct relative file paths");
  assert.ok(Array.isArray(row.buildMs) && row.buildMs.every(number), "Expected build measurements");
  if (row.status === "complete") assert.ok(row.buildMs.length > 0, "Missing build timing");
}

function median(values) {
  if (!values.length) return null;
  const v = values.slice().sort((a, b) => a - b);
  return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2;
}
const sum = (values) => values.reduce((a, b) => a + b, 0);
function score(participants, key, methods) {
  const complete = [],
    incomplete = [];
  for (const p of participants) {
    const rows = p[key];
    if (rows.every((r) => r.status === "pending")) continue;
    if (rows.every((r) => r.status === "complete")) complete.push(rows);
    else
      incomplete.push({
        developer: p.developer,
        outcomes: rows
          .filter((r) => r.status !== "complete")
          .map(({ method, phase, status }) => ({ method, phase, status })),
      });
  }
  const stats = {};
  for (const method of methods) {
    const trials = complete.map((rows) => rows.filter((r) => r.method === method));
    const rows = trials.flat();
    stats[method] = {
      initialMs: median(trials.map((group) => group[0].elapsedMs)),
      followupMs:
        key === "tasks"
          ? median(trials.map((group) => sum(group.slice(1).map((r) => r.elapsedMs))))
          : null,
      phaseMs: Object.fromEntries(
        (key === "tasks" ? phases : ["count"]).map((phase) => [
          phase,
          median(rows.filter((r) => r.phase === phase).map((r) => r.elapsedMs)),
        ]),
      ),
      errors: sum(rows.map((r) => r.errors)),
      help: sum(rows.map((r) => r.help)),
      edited: sum(rows.map((r) => r.edited.length)),
      generated: sum(rows.map((r) => r.generated.length)),
      buildMs: median(rows.flatMap((r) => r.buildMs)),
    };
  }
  const reasons = [];
  if (complete.length < 5) reasons.push("insufficient-sample");
  if (incomplete.length) reasons.push("incomplete-trials");
  if (complete.length >= 5) {
    const positions = key === "tasks" ? phases.length : 1;
    if (
      methods.some(
        (_, i) =>
          new Set(complete.map((rows) => rows[i * positions].method)).size !== methods.length,
      )
    )
      reasons.push("order-imbalance");
    const current = stats[methods.at(-1)];
    const best = (metric) => Math.min(...methods.slice(0, -1).map((m) => stats[m][metric]));
    if (key === "tasks") {
      if (current.initialMs * 10 > best("initialMs") * 11) reasons.push("initial-time");
      if (current.followupMs * 5 > best("followupMs") * 4) reasons.push("followup-time");
    } else if (current.initialMs * 5 > best("initialMs") * 4) reasons.push("editor-time");
    if (current.errors > best("errors")) reasons.push("more-errors");
  }
  return {
    decision: reasons.length ? "hold" : "eligible",
    complete: complete.length,
    incomplete,
    reasons,
    stats: complete.length ? stats : null,
  };
}

export function assess(study, pack, receipts = []) {
  const { participants, ...meta } = study;
  const { participants: expected, ...reference } = template(pack, study.assignments);
  assert.equal(participants.length, expected.length, "Participant rows added or removed");
  assert.deepEqual(meta, reference, "Candidate or protocol mismatch");
  const people = new Set();
  participants.forEach((p, i) => {
    const assigned = expected[i];
    assert.equal(p.project, assigned.project, "Project assignment changed");
    for (const key of ["tasks", "numeric"]) {
      assert.equal(p[key].length, assigned[key].length);
      p[key].forEach((row, j) => validate(row, assigned[key][j]));
    }
    if (p.developer === null) {
      assert.ok(
        [...p.tasks, ...p.numeric].every((r) => r.status === "pending"),
        "Missing developer code",
      );
    } else {
      assert.ok(
        typeof p.developer === "string" &&
          /^[a-z0-9_-]+$/.test(p.developer) &&
          !people.has(p.developer),
        "Expected a unique anonymous developer code",
      );
      people.add(p.developer);
    }
  });
  const platforms = ["linux", "darwin", "win32"];
  const hosts = ["0.4.0-alpha.1", "0.4.0-rc.1"];
  const lifecycle = [
    "save",
    "conflict",
    "rebase",
    "reload",
    "restart",
    "constraint-change",
    "inherit",
    "remove",
  ];
  const matching = receipts.filter(
    (r) =>
      r?.clean === true &&
      r.frozen === true &&
      ["version", "commit", "integrity", "size", "filename"].every((k) => r[k] === pack[k]),
  );
  const missingOS = platforms.filter(
    (p) => !matching.some((r) => r.mode === "package" && r.platform === p),
  );
  const missingHosts = hosts.filter(
    (v) =>
      !matching.some(
        (r) =>
          r.mode === "hosts" &&
          Array.isArray(r.hostVersions) &&
          r.hosts === r.hostVersions.length &&
          r.hostVersions.includes(v) &&
          Array.isArray(r.lifecycle) &&
          lifecycle.every((stage) => r.lifecycle.includes(stage)),
      ),
  );
  const missingChecks = checks.filter(id => !matching.some(r => {
    if (r.mode !== id || r.passed !== true) return false;
    if (id !== "chromium" && id !== "firefox") return true;
    return typeof r.browser === "string" && r.browser.length > 0 &&
      Array.isArray(r.cases) && r.cases.length === 8 &&
      ["peak", "breeder"].every(example => ["light", "dark"].every(theme =>
        ["normal", "slow"].every(scenario => r.cases.some(c => c?.example === example &&
          c.theme === theme && c.scenario === scenario && c.locale === "ko" && c.width === 661))));
  }));
  const desktopRecords = matching.filter(r => r.mode === "windows-desktop");
  const desktop = desktopRecords.length > 0 && desktopRecords.every(r =>
    matching.some(kit => kit.mode === "desktop-kit" && kit.passed === true &&
      desktopPassed(r, kit.pluginSha256)));
  if (!desktop) missingChecks.push("windows-desktop");
  const technical = missingChecks.length || missingOS.length || missingHosts.length ||
    matching.length !== receipts.length ? "hold" : "eligible";
  const surfaces = score(participants, "tasks", ["reuse", "kit", "dslyx"]);
  const fields = score(participants, "numeric", ["code", "editor"]);
  return {
    ...meta,
    developers: people.size,
    surfaces, fields, technical, missingChecks,
    defaults: [technical, surfaces.decision, fields.decision].every(d => d === "eligible")
      ? "eligible" : "hold",
    verification: { missingOS, missingHosts, unmatchedReceipts: receipts.length - matching.length },
    publication: {
      decision: "hold",
      manualChecks: ["license", "registry-permission", "owner-approval"],
    },
  };
}

if (import.meta.main) {
  const [action, file, ...extra] = process.argv.slice(2);
  assert.ok(
    file && ["init", "report"].includes(action),
    "Use study init <file> <benchmark-folder> [count] or study report <file> [receipt.json ...]",
  );
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  assert.equal(git("status", "--porcelain"), "", "Use a clean candidate checkout");
  const root = resolve("artifacts/release", read("package.json").version, commit.slice(0, 12));
  const pack = verifyCandidate(join(root, "candidate"), commit, process.env.DSLYX_INTEGRITY);
  if (action === "init") {
    assert.ok(
      extra.length === 1 || extra.length === 2,
      "Supply the pinned benchmark folder and optional count",
    );
    checkInputs(extra[0]);
    writeFileSync(file, JSON.stringify(template(pack, Number(extra[1] ?? 6)), null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  } else {
    const paths = readdirSync(root)
      .map((p) => join(root, p, "receipt.json"))
      .filter((p) => existsSync(p));
    const result = assess(read(file), pack, [...new Set([...paths, ...extra])].map(read));
    console.log(JSON.stringify(result, null, 2));
    if (result.defaults === "hold") process.exitCode = 3;
  }
}
