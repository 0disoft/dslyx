import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { safePath, stat } from "./project-files.mjs";

// Hash precisely the regular files staged for the probe, never the checkout or node_modules.
export function snapshot(dir, pkg, destination = undefined) {
  const paths = new Set(["package.json"]);
  const client = pkg.exports?.["./client"];
  function entry(value) {
    if (
      typeof value !== "string" ||
      !/^\.\/[\w./-]+$/.test(value) ||
      value
        .split("/")
        .slice(1)
        .some((p) => !p || p.startsWith(".") || p === "node_modules")
    )
      throw Error("unsupported-entry");
    paths.add(value.slice(2));
  }
  entry(client);
  entry(pkg.exports?.["."]);
  entry(pkg.dsh?.bundle?.patch);
  function include(file) {
    const path = safePath(dir, file);
    const meta = stat(path);
    if (!meta) return;
    if (meta.isDirectory()) {
      for (const part of readdirSync(path))
        if (!part.startsWith(".") && part !== "node_modules") include(file + "/" + part);
    } else paths.add(file);
  }
  for (const file of ["lib", "dist", "locale", "icon.svg"]) include(file);
  // The persistent starter imports these two modules from its host entry.
  if (pkg.dependencies?.["@deepseek-ai/schemastery"]) {
    include("dslyx/definition.mjs");
    include("dslyx/vendor/schema.mjs");
  }
  const hash = createHash("sha256");
  for (const file of [...paths].sort()) {
    const path = safePath(dir, file);
    if (!stat(path)?.isFile()) throw Error("missing-or-unsafe-build");
    const bytes = readFileSync(path);
    hash.update(JSON.stringify([file, bytes.length])).update(bytes);
    if (destination) {
      const target = join(destination, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes, { flag: "wx" });
    }
  }
  return { sha256: hash.digest("hex"), client: client.slice(2) };
}
