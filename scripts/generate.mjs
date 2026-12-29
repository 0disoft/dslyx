import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate as createKit } from "./control.mjs";
import { generate } from "../src/generate.mjs";
import { inspectProject } from "../src/inspect.mjs";

const root = mkdtempSync(join(tmpdir(), "dslyx-kit-surfaces-"));
try {
  const { cwd, run } = createKit(root);
  const pkg = join(cwd, "package.json");
  const manifest = JSON.parse(readFileSync(pkg, "utf8"));
  writeFileSync(pkg, JSON.stringify({ ...manifest, dslyx: { surfaces: true } }));
  const folder = join(cwd, "surfaces", "activity");
  mkdirSync(folder, { recursive: true });
  for (const kind of ["sidebar", "main", "settings", "composer"]) {
    const meta =
      kind === "main"
        ? ""
        : kind === "settings"
          ? 'export const meta={namespace:"stable"};'
          : "export const meta={};";
    writeFileSync(
      join(folder, kind + ".tsx"),
      meta +
        `
import type { SurfaceId } from "../../dslyx/surfaces.mjs";
export default function Component({id}: {id:SurfaceId}) {
  const key: "activity" = id;
  return <span>{key}</span>;
}`,
    );
  }
  const result = generate(cwd, { write: true });
  assert.equal(result.entry, "src/client/index.tsx");
  const entry = join(cwd, result.entry);
  const source = readFileSync(entry, "utf8");
  writeFileSync(
    entry,
    result.next[1] +
      '\nimport * as React from "react";\n' +
      source.replace(
        "apply(ctx: any): void {",
        "apply(ctx: any): void {\n  mountSurfaces(ctx, React);",
      ),
  );
  assert.equal(generate(cwd, { write: true }).written, 0);
  assert.equal(inspectProject(cwd).registrations.filter((r) => r.id === "activity").length, 4);
  writeFileSync(
    join(cwd, "tsconfig.surfaces.json"),
    JSON.stringify({
      extends: "./tsconfig.json",
      include: ["src", "surfaces", "dslyx/*.d.mts"],
      compilerOptions: { skipLibCheck: false },
    }),
  );
  run("node_modules/.bin/tsc", ["-p", "tsconfig.surfaces.json"]);
  run("npm", ["run", "build"]);
  run(process.execPath, ["scripts/check.mjs"]);
  assert.match(readFileSync(join(cwd, "lib/client.js"), "utf8"), /activity/);
  // Review and apply a connection over an existing, unmodified set of outputs.
  writeFileSync(entry, source);
  const originalManifest = readFileSync(pkg, "utf8");
  const connect = generate(cwd, { connect: true });
  assert.equal(connect.blocked, false);
  assert.equal(connect.patches.length, 2);
  generate(cwd, { connect: true, apply: connect.token });
  assert.equal(generate(cwd, { connect: true }).token, null);
  assert.equal(inspectProject(cwd).registrations.filter((r) => r.id === "activity").length, 4);
  run("node_modules/.bin/tsc", ["-p", "tsconfig.surfaces.json"]);
  run("npm", ["run", "build"]);
  run(process.execPath, ["scripts/check.mjs"]);
  const remove = generate(cwd, { connect: true, rollback: true });
  generate(cwd, { connect: true, rollback: true, apply: remove.token });
  assert.equal(readFileSync(entry, "utf8"), source);
  assert.equal(readFileSync(pkg, "utf8"), originalManifest);
  assert.equal(
    generate(cwd).changes.every((c) => c.status === "unchanged"),
    true,
  );
  console.log("dsh-kit surface declarations, inspect, tsdown build and plugin checks passed");
} catch (error) {
  console.error(error.stdout, error.stderr);
  throw error;
} finally {
  rmSync(root, { recursive: true, force: true });
}
