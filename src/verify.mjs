import { lstatSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { safePath } from "./project-files.mjs";
import { parseProjectJson, readOptionalFile } from "./check-file.mjs";
import { doctor } from "./doctor.mjs";
import { compareReport } from "./compare.mjs";
import { version, digest } from "./ownership.mjs";
import { extract } from "./extract.mjs";
import { checkWithScope } from "./check.mjs";
import { inspectProject } from "./inspect.mjs";
import { compat, parseHostTimeout, surfaceObservations } from "./compat.mjs";
import { DuplicateSlot, generate, surfaceSource } from "./generate.mjs";

const schemaVersion = 1;

function report(stages) {
  const required = stages.filter((s) => s.required);
  const exitCode = stages.some((s) => s.error)
    ? 2
    : required.some((s) => s.status === "fail")
      ? 1
      : required.some((s) => s.status !== "pass")
        ? 3
        : 0;
  return { schemaVersion, exitCode, stages };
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
      "stage-changes": { type: "boolean" },
      "strict-surfaces": { type: "boolean" },
      json: { type: "boolean" },
      baseline: { type: "string", multiple: true },
      previous: { type: "string", multiple: true },
      replay: { type: "string", multiple: true },
      host: { type: "string", multiple: true },
      run: { type: "boolean" },
      "trust-build": { type: "boolean" },
      timeout: { type: "string", multiple: true },
    },
  });
  const { baseline = [], host = [], replay: cases = [], previous = [], timeout = [] } = values;
  if (values["stage-changes"] && !baseline.length)
    throw Error("--stage-changes requires --baseline <report.json>.");
  if (
    positionals.length !== 1 ||
    !positionals[0] ||
    baseline.length > 1 ||
    previous.length > 1 ||
    timeout.length > 1 ||
    [...host, ...cases, ...previous, ...baseline].some((x) => !x.trim())
  )
    throw Error(
      "Expected one project directory, non-empty paths and at most one of each --baseline, --previous and --timeout.",
    );
  if (
    Boolean(values.run) !== !!host.length ||
    Boolean(values["trust-build"]) !== !!host.length ||
    (!host.length && timeout.length)
  )
    throw Error("Host verification requires --host <executable> --run --trust-build together.");
  const timeoutMs = host.length ? parseHostTimeout(timeout[0]) : null;
  const dir = resolve(positionals[0]);
  if (!lstatSync(dir).isDirectory()) throw Error("Expected a regular project directory");
  const manifest = readOptionalFile(join(dir, "package.json"));
  if (!manifest) throw Error("Expected a regular package.json in " + dir);
  const pkg = parseProjectJson(manifest, "package.json");
  const surfaces = pkg?.dslyx?.surfaces === true;
  const strict = !!values["strict-surfaces"];
  const scope = {
    project: typeof pkg?.name === "string" && pkg.name.trim() ? pkg.name : dir,
    check: null,
    surfaces,
    strict,
    previous: previous.map((p) => resolve(p)),
    replay: cases.map((p) => resolve(p)),
    host: host.map((p) => resolve(p)),
    timeout: timeoutMs,
  };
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
      const {
        evidence,
        status,
        summary,
        rows = [],
        error = undefined,
        basis = undefined,
      } = await run();
      stages.push({
        ...base,
        ...(basis && { basis }),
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
  let analysis;
  await stage("check", ["check", dir], [dir], () => {
    const { evidence, scope: settings } = checkWithScope(dir, (root) => {
      analysis = extract(root);
      return analysis;
    });
    scope.check = digest(JSON.stringify(settings));
    return {
      evidence,
      summary: evidence.errors + " errors, " + evidence.warnings + " warnings",
      status: evidence.errors ? "fail" : "pass",
      rows: evidence.diagnostics,
    };
  });
  await stage("inspect", ["inspect", dir], [dir], () => {
    // If check stopped before extraction completed, inspect still runs independently.
    const evidence = inspectProject(dir, analysis);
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
  analysis = undefined;
  if (surfaces)
    await stage("generate", ["generate", dir], ["package.json"], () => {
      let evidence;
      try {
        evidence = generate(dir);
      } catch (error) {
        if (!strict || !(error instanceof DuplicateSlot)) throw error;
        return { status: "fail", summary: error.message, evidence: { conflict: error.message } };
      }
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
      const { compareSchemas } = await import("./schema-diff.mjs");
      const { readSchema } = await import("./schema-source.mjs");
      const prior = readSchema(before);
      const evidence = compareSchemas(prior, readSchema(after));
      return {
        evidence,
        basis: digest(JSON.stringify(prior)),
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
      const { replayCase } = await import("./replay.mjs");
      const { loadCase } = await import("./replay-case.mjs");
      const spec = loadCase(file);
      const evidence = await replayCase(spec);
      return {
        evidence,
        basis: digest(
          JSON.stringify([spec.fingerprint, spec.scenario, spec.steps, spec.inputs, spec.timeout]),
        ),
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
        const evidence = await compat(dir, {
          host: binaries,
          run: true,
          "trust-build": true,
          timeout: timeout[0],
        });
        const { analysis, cells } = evidence;
        const planned = stages.find((s) => s.id === "generate")?.evidence?.surfaces;
        const incomplete = (c) =>
          strict &&
          planned?.length &&
          c.stage === "register" &&
          c.reason === "not-observed" &&
          (!c.slots ||
            c.slots.every(
              (r) =>
                (r.count === 1 && r.attempts === 1) ||
                (r.count === 0 &&
                  r.attempts === 0 &&
                  planned.some((p) => p.slot === r.slot && p.id === r.id)),
            ));
        const failed =
          analysis.issues.length || cells.some((c) => c.status === "failed" && !incomplete(c));
        const missing = cells.filter((c) => c.status === "unverified");
        const errors = missing.filter(
          (c) => c.stage !== "preflight" && c.reason !== "unsupported-label",
        );
        return {
          evidence,
          summary: cells
            .map((c) => [c.version ?? "unknown host", c.status, c.reason].filter(Boolean).join(" "))
            .join(", "),
          status: failed ? "fail" : missing.length || cells.some(incomplete) ? "unknown" : "pass",
          rows: analysis.slots,
          error: errors.map((c) => c.reason).join(", "),
        };
      },
    );
  }
  if (surfaces || strict) {
    stages.push(connectionStage(stages, strict, host, surfaces, args));
  }
  const metadata = { schemaVersion, toolVersion: version, scope };
  if (baseline.length) {
    const file = resolve(baseline[0]);
    await stage("comparison", ["verify", ...args.filter((a) => a !== "--json")], [file], () =>
      compareReport(file, { ...metadata, stages }, !!values["stage-changes"]),
    );
  }
  return { ...report(stages), ...metadata };
}

function connectionStage(stages, strict, host, surfaces, args) {
  const evidenceFor = (id) => stages.find((s) => s.id === id)?.evidence;
  const plan = evidenceFor("generate");
  const source = evidenceFor("inspect")?.registrations ?? [];
  const cells = evidenceFor("compat")?.cells ?? [];
  const slots = (plan?.surfaces ?? []).map(({ file, slot, id }) => {
    const { matches, current, linked } = surfaceSource(plan, source, slot, id);
    const hosts = surfaceObservations(cells, slot, id);
    const conflict = matches.length > 1 || hosts.some((h) => h.status === "fail");
    const confirmed =
      !host.length || (hosts.length === host.length && hosts.every((h) => h.status === "pass"));
    return {
      file,
      slot,
      id,
      current,
      source: matches,
      hosts,
      status: conflict ? "fail" : linked && confirmed ? "pass" : "unknown",
      reason: conflict
        ? "duplicate-registration"
        : !current
          ? "regenerate-required"
          : !linked
            ? "mount-unverified"
            : !confirmed
              ? "runtime-unverified"
              : null,
    };
  });
  const failed = plan?.blocked || plan?.conflict || slots.some((s) => s.status === "fail");
  const passed = slots.filter((s) => s.status === "pass").length;
  const reason = !surfaces
    ? "surfaces-disabled"
    : !plan
      ? "plan-unavailable"
      : (plan.conflict ??
        (plan.blocked ? "output-conflict" : !slots.length ? "no-surfaces" : null));
  return {
    id: "connections",
    required: strict,
    status: failed ? "fail" : slots.length && passed === slots.length ? "pass" : "unknown",
    summary:
      reason ??
      [
        passed +
          "/" +
          slots.length +
          (host.length ? " source and host checks" : " source checks, runtime not requested"),
        ...slots.filter((s) => s.reason).map((s) => s.slot + ":" + s.id + " " + s.reason),
      ].join(" · "),
    evidence: { reason, requestedHosts: host.length, slots },
    locations: locations(
      slots.map((s) => s.file),
      slots.flatMap((s) => s.source),
    ),
    command: ["dslyx", "verify", ...args.filter((arg) => arg !== "--json"), "--json"],
  };
}
