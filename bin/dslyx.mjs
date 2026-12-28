#!/usr/bin/env node
import { resolve } from "node:path";

const args = process.argv.slice(2);
const json = args.includes("--json");
const usage = "Usage: dslyx check [directory] [--json] | dslyx dev [entry.jsx] [--port 5173]";
try {
  if (args.includes("--help") || args.includes("-h")) console.log(usage);
  else if (args[0] === "dev") {
    const options = {};
    for (let i = 1; i < args.length; i++) {
      if (args[i] === "--port" && /^\d+$/.test(args[i + 1])) options.port = Number(args[++i]);
      else if (!args[i].startsWith("-") && !options.entry) options.entry = args[i];
      else throw Error(usage);
    }
    const { serve } = await import("../playground/server.mjs");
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
