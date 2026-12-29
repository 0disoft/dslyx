#!/usr/bin/env node
import { layouts, featureHelp } from "../src/features.mjs";
import { parseArgs } from "node:util";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const json = args.includes("--json");
const usage =
  "Usage: dslyx check [directory] [--json] [--playground [--locale en]] | dslyx dev [entry.jsx|project-directory] [--port 5173] [--experimental-fields | --generate]\n" +
  "  dslyx verify <directory> [--strict-surfaces] [--baseline report.json [--stage-changes]] [--previous path] [--replay case.json] [--host executable --run --trust-build [--timeout ms]] [--json]\n" +
  "  dslyx visual [directory] [--full | --case ID | --replay case.json] [--out directory] [--json]\n" +
  "  dslyx update [directory] [--explain | [--restore ID] [--write]] [--json]\n" +
  "  dslyx replay <case.json> [--json] | dslyx replay --fingerprint <definition.mjs> [--json]\n" +
  "  dslyx schema diff <old> <new> [--json]\n" +
  "  dslyx compat <directory> [--host executable] [--run --trust-build] [--timeout ms] [--json]\n" +
  "  dslyx generate [directory] [--write | --connect [--apply sha256]] [--rollback] [--json]\n" +
  "  dslyx inspect [directory] [--json]\n" +
  "  dslyx doctor [directory] [--json]\n" +
  "  dslyx create dsh-name --template " + layouts.join("|") + " [--dry-run] [--json]\n" +
  "  dslyx add [directory] --feature " + featureHelp + " [--write] [--json]";
try {
  if (args.includes("--help") || args.includes("-h")) console.log(usage);
  else if (args[0] === "verify") {
    const { verify, inputError } = await import("../src/verify.mjs");
    const options = args.slice(1);
    const result = await verify(options).catch((error) => inputError(options, error.message));
    for (const step of result.stages) {
      if (step.error) console.error(step.id, step.error);
      if (!json) {
        console.log(
          step.status,
          step.id,
          step.required ? "required" : "optional",
          step.summary ?? step.reason ?? "",
        );
        if (step.id === "comparison") {
          for (const stage of step.evidence?.stageChanges?.stages ?? []) {
            const n = stage.counts;
            console.log(
              "  ",
              stage.id,
              n
                ? n.added + " added, " + n.existing + " existing, " + n.resolved + " resolved"
                : stage.status,
              stage.reason ?? "",
            );
            for (const row of stage.groups ?? []) {
              if (!row.added && !row.resolved) continue;
              const location = row.step ? ["step " + row.step, row.action] : [row.file, row.target];
              console.log(
                "    ",
                row.added ? "+" + row.added : "-" + row.resolved,
                row.code,
                ...location.filter(Boolean),
              );
            }
          }
          for (const row of step.evidence?.groups ?? []) {
            if (!row.added && !row.resolved) continue;
            const delta = row.added ? "+" + row.added : "-" + row.resolved;
            console.log(
              "  ",
              delta,
              row.severity,
              row.code,
              JSON.stringify([row.file, row.namespace, row.locale, row.key]),
            );
          }
        }
        if (step.command && step.status !== "pass")
          console.log("  argv", JSON.stringify(step.command));
      }
    }
    if (json) console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.exitCode;
  } else if (["create", "add"].includes(args[0])) {
    const fresh = args[0] === "create";
    const option = fresh ? "template" : "feature";
    const { values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: {
        [option]: { type: "string", multiple: true },
        [fresh ? "dry-run" : "write"]: { type: "boolean" },
        json: { type: "boolean" },
      },
    });
    if (positionals.length > 1 || (fresh && !positionals[0]) || values[option]?.length !== 1)
      throw Error(usage);
    const { scaffold } = await import("../src/scaffold.mjs");
    const write = fresh ? !values["dry-run"] : Boolean(values.write);
    const result = await scaffold(args[0], positionals[0] ?? ".", values[option][0], write);
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(result.dir);
      for (const { file, status } of result.changes) console.log(status, file);
      console.log(
        result.blocked
          ? "Conflict. No files written."
          : write
            ? result.written +
              " project files written." +
              (result.recordWritten ? " Generation record saved." : "")
            : "Preview only. No files written.",
      );
    }
    if (result.blocked) process.exitCode = 1;
  } else if (args[0] === "update") {
    const { values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        write: { type: "boolean" },
        restore: { type: "string" },
        explain: { type: "boolean" },
      },
    });
    if (positionals.length > 1 || values.restore === "") throw Error(usage);
    const { update } = await import("../src/update.mjs");
    const result = await update(positionals[0] ?? ".", values);
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(result.dir, "dslyx", result.version);
      for (const { file, status, current, target } of result.changes) {
        console.log(status, file);
        if (["untracked", "modified", "user"].includes(status) && current !== target)
          console.log("  SHA-256", current, "→", target);
      }
      if (!result.changes.length || result.changes.some((c) => c.status === "untracked"))
        console.log(
          "No ownership record for some files. Generate a separate reference project and compare manually.",
        );
      if (result.explanation) {
        const { formatExplanation } = await import("../src/update-explain.mjs");
        console.log(formatExplanation(result.explanation));
      }
      if (result.backup)
        console.log(
          "Preview restore: dslyx update",
          JSON.stringify(result.dir),
          "--restore",
          result.backup,
        );
      console.log(
        result.blocked
          ? values.restore
            ? "Restore conflict. No files written."
            : "Settings update blocked. Compare modified, missing, unsafe or untracked vendor files with a clean copy. No files written."
          : values.write
            ? result.written + " files written, including records."
            : "Preview only. No files written.",
      );
    }
    if (result.blocked) process.exitCode = 1;
  } else if (args[0] === "replay") {
    const { values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: { json: { type: "boolean" }, fingerprint: { type: "string" } },
    });
    if (values.fingerprint !== undefined) {
      if (!values.fingerprint || positionals.length) throw Error(usage);
      const { definition } = await import("../src/replay-case.mjs");
      const { fingerprint } = definition(values.fingerprint);
      console.log(json ? JSON.stringify({ fingerprint }) : fingerprint);
    } else {
      if (positionals.length !== 1) throw Error(usage);
      const { replay } = await import("../src/replay.mjs");
      const report = await replay(positionals[0]);
      if (json) console.log(JSON.stringify(report, null, 2));
      else {
        if ("step" in report)
          console.log("Failed at step", report.step, report.action, report.reason);
        else console.log("Passed", report.steps, "steps");
        console.log(
          report.state,
          "revision",
          report.revision,
          "requests",
          report.requests,
          "operations",
          report.operations,
        );
      }
      if (report.status === "failed") process.exitCode = 1;
    }
  } else if (args[0] === "schema" && args[1] === "diff") {
    const { positionals } = parseArgs({
      args: args.slice(2),
      allowPositionals: true,
      options: { json: { type: "boolean" } },
    });
    if (positionals.length !== 2) throw Error(usage);
    const { schemaDiff } = await import("../src/schema-diff.mjs");
    const report = schemaDiff(positionals[0], positionals[1]);
    if (json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log("Schema diff", report.status);
      for (const { risk, code, ...detail } of report.changes)
        console.log(risk, code, JSON.stringify(detail));
      for (const { code, ...detail } of report.review)
        console.log("review", code, JSON.stringify(detail));
    }
    if (report.counts.high) process.exitCode = 1;
  } else if (args[0] === "compat") {
    const { values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: {
        host: { type: "string", multiple: true },
        run: { type: "boolean" },
        "trust-build": { type: "boolean" },
        timeout: { type: "string" },
        json: { type: "boolean" },
      },
    });
    if (positionals.length !== 1) throw Error(usage);
    const { compat } = await import("../src/compat.mjs");
    const report = await compat(positionals[0], values);
    if (json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(
        report.analysis.name,
        report.platform,
        report.analysis.artifact?.sha256 ?? report.analysis.buildIssue,
      );
      for (const row of report.analysis.slots) console.log(row.slot, row.id);
      for (const issue of report.analysis.issues)
        console.log(issue.code, issue.service ?? issue.slot, issue.id ?? "");
      for (const cell of report.cells)
        console.log(
          cell.version ?? "unknown host",
          "static",
          cell.inference,
          "runtime",
          cell.status,
          cell.stage,
          cell.reason ?? "",
          ...(cell.cleanupErrorCode ? ["cleanup", cell.cleanupErrorCode] : []),
        );
    }
    if (report.analysis.issues.length || report.cells.some((c) => c.status === "failed"))
      process.exitCode = 1;
    else if (values.run && report.cells.some((c) => c.status !== "passed")) process.exitCode = 2;
  } else if (args[0] === "generate") {
    const { values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        write: { type: "boolean" },
        connect: { type: "boolean" },
        apply: { type: "string" },
        rollback: { type: "boolean" },
      },
    });
    if (positionals.length > 1) throw Error(usage);
    const { generate } = await import("../src/generate.mjs");
    const result = generate(positionals[0] ?? ".", values);
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      for (const { slot, id, file } of result.surfaces) console.log(slot, id, file);
      for (const { file, status } of result.changes) console.log(status, file);
      if ("patches" in result) {
        for (const patch of result.patches) console.log(patch);
        for (const line of result.next) console.log(line);
      } else if (result.blocked)
        console.log("Conflict. No files written. Review untracked or edited outputs.");
      else {
        console.log(
          values.write ? result.written + " files changed." : "Preview only. No files written.",
        );
        for (const line of result.next) console.log(line);
      }
    }
    if (result.blocked) process.exitCode = 1;
  } else if (args[0] === "inspect") {
    const { positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: { json: { type: "boolean" } },
    });
    if (positionals.length > 1) throw Error(usage);
    const { inspectProject } = await import("../src/inspect.mjs");
    const result = inspectProject(resolve(positionals[0] ?? "."));
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      const at = (p) => p.file + ":" + p.line + ":" + p.column;
      console.log("Entry:", result.entry ?? "unknown");
      for (const row of result.imports) console.log("import", at(row), "→", row.target);
      for (const row of result.registrations)
        console.log("slot", row.path.map(at).join(" → "), row.slot, row.id);
      for (const row of result.translations)
        console.log(
          "translation",
          at(row),
          row.namespace ?? "?",
          row.key ?? "?",
          ...row.definitions.map((d) => d.locale + " " + at(d)),
        );
      for (const row of result.unresolved) console.log("unknown", at(row), row.reason);
    }
  } else if (args[0] === "doctor") {
    const { positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: { json: { type: "boolean" } },
    });
    if (positionals.length > 1) throw Error(usage);
    const { doctor } = await import("../src/doctor.mjs");
    const result = doctor(resolve(positionals[0] ?? "."));
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(
        result.status,
        result.format,
        result.entry ?? "unknown entry",
        "storage:",
        result.storage,
      );
      console.log(
        "Client inject:",
        result.services?.join(", ") ?? "unknown",
        "/ required:",
        result.required.join(", "),
      );
      console.log(
        "Manifest:",
        result.manifest.required,
        result.manifest.injected ? "present" : "required for settings",
      );
      for (const key of ["settings", "sidebar", "forms"])
        console.log(key, JSON.stringify(result[key]));
      for (const line of [...result.issues, ...result.next]) console.log(line);
    }
    if (result.issues.length) process.exitCode = 1;
  } else if (args[0] === "visual") {
    const { values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        full: { type: "boolean" },
        case: { type: "string" },
        replay: { type: "string" },
        out: { type: "string" },
      },
    });
    if (
      positionals.length > 1 ||
      values.out === "" ||
      values.case === "" ||
      values.replay === "" ||
      [values.full, values.case, values.replay].filter(Boolean).length > 1
    )
      throw Error(usage);
    const { visual } = await import("../playground/visual.mjs");
    const result = await visual(resolve(positionals[0] ?? "."), values);
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      for (const c of result.cases) {
        if ("cli" in c) {
          console.log("Replay", c.ok ? "matched" : "failed", "at step", c.step, c.issue?.code ?? "");
          console.log("CLI", c.cli, "screen", c.screen);
        } else if (c.issue) console.log(c.id, c.issue.code, c.issue.stage, c.issue.selector, c.hash);
      }
      if (result.output) console.log("Report:", result.output);
      console.log(result.cases.length, "cases,", result.failed, "failures");
    }
    if (result.failed) process.exitCode = 1;
  } else if (args[0] === "dev") {
    const options = {};
    for (let i = 1; i < args.length; i++) {
      if (args[i] === "--port" && /^\d+$/.test(args[i + 1])) options.port = Number(args[++i]);
      else if (args[i] === "--generate") options.generate = true;
      else if (args[i] === "--experimental-fields") options.fields = true;
      else if (!args[i].startsWith("-") && !options.entry) options.entry = args[i];
      else throw Error(usage);
    }
    const { serve } = await import("../playground/server.mjs");
    if (options.entry && !options.fields)
      console.error(
        "Run only trusted local code. Mock storage does not test DSH registration or permissions.",
      );
    const server = await serve(options);
    console.log(
      (options.fields
        ? "dslyx Playground · Experimental fields · "
        : "dslyx Playground · MOCK · ") + server.url,
    );
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
  } else {
    const { check } = await import("../src/check.mjs");
    const { values, positionals } = parseArgs({
      args: args.slice(1),
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        playground: { type: "boolean" },
        locale: { type: "string" },
      },
    });
    if (
      args[0] !== "check" ||
      positionals.length > 1 ||
      (values.locale !== undefined && !values.playground)
    )
      throw Error(usage);
    const root = resolve(positionals[0] ?? ".");
    const result = check(root);
    if (values.playground) {
      const { report } = await import("../playground/report.mjs");
      const playground = await report(root, result.diagnostics, values.locale);
      // A dynamic expression may contain literals that are not translation keys.
      for (const d of result.diagnostics)
        if (d.code === "dynamic-key") {
          d.key = null;
          d.fix = "Review the observed call site or exercise the unverified path.";
        }
      Object.assign(result, { playground });
      if (!json) {
        console.log(playground.screen, playground.hash);
        for (const row of playground.lookups)
          console.log(
            `${row.file}:${row.line}:${row.column}`,
            row.status,
            row.key ?? "[dynamic]",
            row.fallback ?? "",
            row.element ?? "",
          );
      }
    }
    if (json) console.log(JSON.stringify(result, null, 2));
    else {
      for (const d of result.diagnostics) {
        console.log(
          `${d.file}:${d.line}:${d.column} ${d.severity} ${d.code} [${d.namespace ?? "*"} / ${d.locale ?? "*"}] ${d.key ?? ""}\n  ${d.fix}`,
        );
      }
      console.log(
        `${result.errors} errors, ${result.warnings} warnings, ${result.calls} calls, ${result.allowed} allowed`,
      );
    }
    process.exitCode = result.errors ? 1 : 0;
  }
} catch (err) {
  if (json) console.log(JSON.stringify({ error: err.message }));
  else console.error(err.message);
  process.exitCode = 2;
}
