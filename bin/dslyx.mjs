#!/usr/bin/env node
import { resolve } from "node:path";
import { check } from "../src/check.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const usage = "Usage: dslyx check [directory] [--json]";
try {
  if (args.includes("--help") || args.includes("-h")) console.log(usage);
  else {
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
