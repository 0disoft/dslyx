import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { verifyCandidate } from "../candidate.mjs";
import { apply } from "./select-diff.mjs";
import { projects, plan } from "./select-projects.mjs";
import { exercise } from "./select-web.mjs";

const [binary, parent] = process.argv.slice(2);
assert.ok(binary && parent, "Pass a DSH CLI and the directory containing both checkouts");
const cli = resolve(binary);
const old = "4716de9e9d11254db8aebef41bdc2d833d7942d1";
const phases = ["baseline", "adopt", "option", "translate", "update", "remove"];
const read = (file) => readFileSync(file, "utf8");
const output = resolve("artifacts/release", JSON.parse(read("package.json")).version);
mkdirSync(output, { recursive: true });
const report = join(mkdtempSync(join(output, "select-")), "cost.json");
console.log(report);
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, {
  cwd, encoding: "utf8", timeout: 180000, stdio: ["ignore", "pipe", "inherit"],
});
const evidence = {
  previous: old, version: JSON.parse(read("package.json")).version,
  host: run(process.cwd(), cli, "--version").trim(), node: process.version,
  kit: { version: JSON.parse(read("node_modules/create-dsh-kit/package.json")).version,
    status: "not-comparable", reason: "No standalone select adapter for existing builds" },
  trials: [],
};
if (process.env.DSLYX_CANDIDATE) {
  const commit = run(process.cwd(), "git", "rev-parse", "HEAD").trim();
  const pack = verifyCandidate(process.env.DSLYX_CANDIDATE, commit, process.env.DSLYX_INTEGRITY);
  evidence.commit = commit;
  evidence.integrity = pack.integrity;
}
const root = mkdtempSync(join(homedir(), ".dslyx-select-"));
const previous = join(root, "previous");
const save = () => writeFileSync(report, JSON.stringify(evidence, null, 2) + "\n");

async function trial(project, method) {
  const dir = join(root, project.key + "-" + method);
  const record = { project: project.name, pin: project.pin, method, failures: 0, recoveries: 0, rows: [] };
  evidence.trials.push(record);
  save();
  run(root, "git", "clone", "--quiet", "--shared", "--no-checkout", resolve(parent, project.name), dir);
  run(dir, "git", "checkout", "-q", "--detach", project.pin);
  cpSync(resolve(parent, project.name, "node_modules"), join(dir, "node_modules"), { recursive: true, verbatimSymlinks: true });
  record.typescript = JSON.parse(read(join(dir, "node_modules/typescript/package.json"))).version;
  const original = Object.fromEntries([project.entry, ...project.files].map((f) => [f, read(join(dir, f))]));
  const clean = () => assert.equal(run(dir, "git", "status", "--porcelain"), "");
  clean();
  const bundle = join(dir, project.bundle);
  let initial, previousSize, saved;
  const outcomes = [];
  try {
    for (const [i, phase] of phases.entries()) {
      const library = i < 4 ? previous : process.cwd();
      const start = performance.now();
      const files = await plan(original, project, method, i, library);
      if (phase === "translate" && project.key === "ci")
        assert.ok(files["src/client/i18n.ts"].includes('"currency.auto": "기기 기본값"'));
      const cost = apply(dir, original, project, files);
      if (i && phase !== "update") assert.ok(cost.files.length > 0, phase);
      const prepareMs = Math.round(performance.now() - start);
      const repeat = apply(dir, original, project, await plan(original, project, method, i, library));
      assert.deepEqual(repeat.files, []);
      const begin = performance.now();
      run(dir, "npm", "run", "build");
      const buildMs = Math.round(performance.now() - begin);
      const bytes = readFileSync(bundle);
      const gzip = gzipSync(bytes, { level: 9 }).length;
      if (!i) initial = bytes;
      const row = { phase, ...cost, prepareMs, buildMs, gzip, delta: gzip - (previousSize ?? gzip), reapplied: 0 };
      record.rows.push(row);
      previousSize = gzip;
      if (phase === "remove") {
        clean();
        assert.ok(initial.equals(bytes), "Restored client differs");
        row.restored = true;
      }
      save();
      saved = await exercise(cli, dir, project, i, saved);
      row.browser = saved.chrome;
      row.keyboard = saved.keys;
      row.verifiedPreviousSave = i > 0;
      row.selection = saved.saved;
      row.defaults = saved.document?.defaults;
      outcomes.push([saved.keys, saved.saved, saved.document]);
      console.log(project.key, method, phase, buildMs, gzip, "OK");
      save();
    }
    return { outcomes, baseline: record.rows[0].gzip };
  } catch (error) {
    record.failures++;
    apply(dir, original, project, original);
    clean();
    record.recoveries++;
    throw error;
  } finally {
    save();
  }
}

try {
  mkdirSync(previous);
  execFileSync("tar", ["-x", "-C", previous], {
    input: execFileSync("git", ["archive", old, "src", "package.json"], { maxBuffer: 8 * 1024 * 1024 }),
  });
  for (const project of projects) {
    const order = project.key === "ci" ? ["manual", "dslyx"] : ["dslyx", "manual"];
    const a = await trial(project, order[0]);
    const b = await trial(project, order[1]);
    assert.deepEqual(a.outcomes, b.outcomes);
    assert.equal(a.baseline, b.baseline);
  }
  evidence.complete = true;
  save();
} finally {
  rmSync(root, { recursive: true, force: true });
}
