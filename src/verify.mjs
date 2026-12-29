import { lstatSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { safePath } from "./scaffold.mjs";
import { readOptionalFile } from "./check-file.mjs";
import { doctor } from "./doctor.mjs";
import { check } from "./check.mjs";
import { inspectProject } from "./inspect.mjs";
import { generate } from "./generate.mjs";

function report(stages) {
  const required = stages.filter((s) => s.required);
  const exitCode = stages.some((s) => s.error)
    ? 2
    : required.some((s) => s.status === "fail")
      ? 1
      : required.some((s) => s.status !== "pass")
        ? 3
        : 0;
  return { schemaVersion: 1, exitCode, stages };
}

export function inputError(args, message) {
  return report([
    {
      id: "input",
      required: true,
      status: "unknown",
      error: message,
      evidence: null,
      locations: [],
      command: ["dslyx", "verify", ...args],
    },
  ]);
}

function locations(files, rows = []) {
  const locations = files.filter(Boolean).map((file) => ({ file }));
  for (const { file, line, column } of rows) if (file) locations.push({ file, line, column });
  return locations;
}

export async function verify(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      previous: { type: "string", multiple: true },
      replay: { type: "string", multiple: true },
      host: { type: "string", multiple: true },
      run: { type: "boolean" },
      "trust-build": { type: "boolean" },
      timeout: { type: "string", multiple: true },
    },
  });
  const { host = [], replay: cases = [], previous = [], timeout = [] } = values;
  if (
    positionals.length !== 1 ||
    !positionals[0] ||
    previous.length > 1 ||
    timeout.length > 1 ||
    [...host, ...cases, ...previous].some((x) => !x.trim())
  )
    throw Error(
      "Expected one project directory, non-empty paths and at most one --previous and --timeout.",
    );
  if (
    Boolean(values.run) !== !!host.length ||
    Boolean(values["trust-build"]) !== !!host.length ||
    (!host.length && timeout.length)
  )
    throw Error("Host verification requires --host <executable> --run --trust-build together.");
  if (timeout.length && (!/^\d+$/.test(timeout[0]) || +timeout[0] < 100 || +timeout[0] > 600000))
    throw Error("Use --timeout 100..600000 (milliseconds per host).");
  const dir = resolve(positionals[0]);
  if (!lstatSync(dir).isDirectory()) throw Error("Expected a regular project directory");
  const manifest = readOptionalFile(join(dir, "package.json"));
  if (!manifest) throw Error("Expected a regular package.json in " + dir);
  const surfaces = JSON.parse(manifest)?.dslyx?.surfaces === true;
  const stages = [];
  function skip(id, reason) {
    stages.push({
      id,
      required: false,
      status: "skipped",
      reason,
      evidence: null,
      locations: [],
      command: null,
    });
  }
  async function stage(id, argv, files, run) {
    const base = { id, required: true, command: ["dslyx", ...argv, "--json"] };
    try {
      const { evidence, status, summary, rows = [], error = undefined } = await run();
      stages.push({
        ...base,
        status,
        summary,
        evidence,
        locations: locations(files, rows),
        ...(error && { error }),
      });
    } catch (error) {
      stages.push({
        ...base,
        status: "unknown",
        evidence: null,
        locations: locations(files),
        error: error.message,
      });
    }
  }
  await stage("doctor", ["doctor", dir], ["package.json"], () => {
    const evidence = doctor(dir);
    return {
      evidence,
      summary: [
        evidence.status,
        ...evidence.issues,
        ...(evidence.status === "unknown" ? evidence.next : []),
      ].join(" · "),
      status: evidence.issues.length ? "fail" : evidence.status === "unknown" ? "unknown" : "pass",
      rows: [{ file: evidence.entry }],
    };
  });
  await stage("check", ["check", dir], [dir], () => {
    const evidence = check(dir);
    return {
      evidence,
      summary: evidence.errors + " errors, " + evidence.warnings + " warnings",
      status: evidence.errors ? "fail" : "pass",
      rows: evidence.diagnostics,
    };
  });
  await stage("inspect", ["inspect", dir], [dir], () => {
    const evidence = inspectProject(dir);
    return {
      evidence,
      summary:
        (evidence.entry ?? "unknown entry") +
        " · " +
        evidence.registrations.length +
        " registrations, " +
        evidence.unresolved.length +
        " unresolved references",
      status: evidence.entry ? "pass" : "unknown",
      rows: [...evidence.registrations, ...evidence.unresolved],
    };
  });
  if (surfaces)
    await stage("generate", ["generate", dir], ["package.json"], () => {
      const evidence = generate(dir);
      return {
        evidence,
        summary: evidence.blocked
          ? "Output conflict"
          : evidence.surfaces.length + " surfaces, no writes",
        status: evidence.blocked ? "fail" : "pass",
        rows: [...evidence.surfaces, ...evidence.changes],
      };
    });
  else skip("generate", "surfaces-disabled");
  if (previous.length) {
    const before = resolve(previous[0]);
    const after = lstatSync(before, { throwIfNoEntry: false })?.isFile()
      ? join(dir, "dslyx/definition.mjs")
      : dir;
    await stage("schema", ["schema", "diff", before, after], [before, after], async () => {
      if (after !== dir) safePath(dir, "dslyx/definition.mjs");
      const { schemaDiff } = await import("./schema-diff.mjs");
      const evidence = schemaDiff(before, after);
      return {
        evidence,
        summary: evidence.status + " · " + evidence.changes.length + " changes",
        status: evidence.counts.high ? "fail" : evidence.review.length ? "unknown" : "pass",
        rows: evidence.review,
      };
    });
  } else skip("schema", "no-previous");
  if (!cases.length) skip("replay", "no-case");
  for (const [index, path] of cases.entries()) {
    const file = resolve(path);
    await stage(index ? "replay-" + (index + 1) : "replay", ["replay", file], [file], async () => {
      const { replay } = await import("./replay.mjs");
      const evidence = await replay(file);
      return {
        evidence,
        summary:
          "step" in evidence
            ? "Step " + evidence.step + " · " + evidence.reason
            : evidence.steps + " steps",
        status: evidence.status === "passed" ? "pass" : "fail",
      };
    });
  }
  if (!host.length) skip("compat", "no-host");
  else {
    const binaries = host.map((h) => resolve(h));
    await stage(
      "compat",
      [
        "compat",
        dir,
        ...binaries.flatMap((h) => ["--host", h]),
        "--run",
        "--trust-build",
        ...(timeout.length ? ["--timeout", timeout[0]] : []),
      ],
      [dir, ...binaries],
      async () => {
        for (const binary of binaries)
          if (!statSync(binary)?.isFile()) throw Error("Expected a host executable: " + binary);
        const { compat } = await import("./compat.mjs");
        const evidence = await compat(dir, {
          host: binaries,
          run: true,
          "trust-build": true,
          timeout: timeout[0],
        });
        const { analysis, cells } = evidence;
        const failed = analysis.issues.length || cells.some((c) => c.status === "failed");
        const missing = cells.filter((c) => c.status === "unverified");
        const errors = missing.filter(
          (c) => c.stage !== "preflight" && c.reason !== "unsupported-label",
        );
        return {
          evidence,
          summary: cells
            .map((c) => [c.version ?? "unknown host", c.status, c.reason].filter(Boolean).join(" "))
            .join(", "),
          status: failed ? "fail" : missing.length ? "unknown" : "pass",
          rows: analysis.slots,
          error: errors.map((c) => c.reason).join(", "),
        };
      },
    );
  }
  return report(stages);
}
