#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const json = args.includes("--json");
const usage =
  "Usage: dslyx check [directory] [--json] | dslyx dev [entry.jsx|settings-directory] [--port 5173]\n" +
  "  dslyx update [directory] [--restore ID] [--write] [--json]\n" +
  "  dslyx doctor [directory] [--json]\n" +
  "  dslyx create dsh-name --template settings|list|custom [--dry-run] [--json]\n" +
  "  dslyx add [directory] --feature check|language|settings|list|custom [--write] [--json]";
try {
  if (args.includes("--help") || args.includes("-h")) console.log(usage);
  else if (["create", "add"].includes(args[0])) {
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
      if (result.backup)
        console.log(
          "Preview restore: dslyx update",
          JSON.stringify(result.dir),
          "--restore",
          result.backup,
        );
      console.log(
        result.blocked
          ? "Restore conflict. No files written."
          : values.write
            ? result.written + " files written, including records."
            : "Preview only. No files written.",
      );
    }
    if (result.blocked) process.exitCode = 1;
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
      for (const key of ["settings", "sidebar", "forms"]) console.log(key, JSON.stringify(result[key]));
      for (const line of [...result.issues, ...result.next]) console.log(line);
    }
    if (result.issues.length) process.exitCode = 1;
  } else if (args[0] === "dev") {
    const options = {};
    for (let i = 1; i < args.length; i++) {
      if (args[i] === "--port" && /^\d+$/.test(args[i + 1])) options.port = Number(args[++i]);
      else if (!args[i].startsWith("-") && !options.entry) options.entry = args[i];
      else throw Error(usage);
    }
    const { serve } = await import("../playground/server.mjs");
    if (options.entry)
      console.error(
        "Run only trusted local code. Mock storage does not test DSH registration or permissions.",
      );
    const server = await serve(options);
    console.log("dslyx Playground · MOCK · " + server.url);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
  } else {
    const { check } = await import("../src/check.mjs");
    const [command, dir = ".", ...rest] = args.filter((arg) => arg !== "--json");
    if (command !== "check" || rest.length || dir.startsWith("-")) throw Error(usage);
    const result = check(resolve(dir));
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
