import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { generate } from "../src/generate.mjs";

test("surface rendering preserves the host result type and rejects incompatible components", (t) => {
  const root = mkdtempSync(join(tmpdir(), "dslyx-types-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "dsh-demo", dslyx: { surfaces: true } }),
  );
  generate(root, { write: true });
  const file = resolve("tests/surface-consumer.mts");
  const invalid = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.endsWith("// reject"));
  assert.equal(invalid.length, 5);
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2023,
    types: [],
    paths: {
      "generated/surfaces.mjs": [join(root, "dslyx/surfaces.d.mts")],
    },
  });
  const errors = ts.getPreEmitDiagnostics(program);
  const lines = errors.map(
    (d) => d.file?.text.split(/\r?\n/)[d.file.getLineAndCharacterOfPosition(d.start).line],
  );
  assert.deepEqual(
    lines,
    invalid,
    ts.formatDiagnostics(errors, {
      getCurrentDirectory: () => root,
      getCanonicalFileName: (name) => name,
      getNewLine: () => "\n",
    }),
  );
  assert.ok(errors.every((d) => [2322, 2345].includes(d.code)));
});
