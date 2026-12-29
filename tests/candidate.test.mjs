import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beginReceipt, integrity, verifyCandidate } from "../scripts/candidate.mjs";

test("rejects a different source commit, pin or same-sized archive before installation", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dslyx-pin-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const filename = "dslyx-" + version + ".tgz";
  const record = { version, commit: "first", filename, size: 4, integrity: integrity("good") };
  writeFileSync(join(dir, "candidate.json"), JSON.stringify(record));
  writeFileSync(join(dir, filename), "good");
  assert.deepEqual(verifyCandidate(dir, "first", record.integrity), record);
  assert.throws(() => verifyCandidate(dir, "second"));
  assert.throws(() => verifyCandidate(dir, "first", integrity("else")));
  writeFileSync(join(dir, "candidate.json"), JSON.stringify({ ...record, version: "0.0.0" }));
  assert.throws(() => verifyCandidate(dir, "first"), /version differs/);
  writeFileSync(join(dir, "candidate.json"), JSON.stringify(record));
  writeFileSync(join(dir, filename), "edit");
  assert.throws(() => verifyCandidate(dir, "first"));
});

test("a failed recheck leaves no stale success receipt and preserves the candidate", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dslyx-repeat-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const receipt = beginReceipt(dir);
  assert.equal(receipt, join(dir, "receipt.json"));
  writeFileSync(receipt, '{"passed":true}');
  writeFileSync(join(dir, "candidate.json"), '{"commit":"old"}');
  beginReceipt(dir);
  assert.throws(() => verifyCandidate(dir, "new"), /revision differs/);
  assert.throws(() => readFileSync(receipt), { code: "ENOENT" });
});
