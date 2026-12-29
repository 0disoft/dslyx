import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { request } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPatch } from "diff";
import { openFields, fieldPatch, previewFields } from "../playground/field-editor.mjs";
import { serve } from "../playground/server.mjs";
import { scaffold } from "../src/scaffold.mjs";
import { definition } from "../src/replay-case.mjs";
async function fixture(t) {
  const tmp = mkdtempSync(join(tmpdir(), "dslyx-edit-")),
    root = join(tmp, "dsh-edit");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  await scaffold("create", root, "settings", true);
  const file = join(root, "dslyx/definition.mjs"),
    settings = join(root, "dslyx/settings.mjs");
  return { root, file, settings, text: readFileSync(file, "utf8") };
}
test("zero patch, token edits preserve comments, CRLF and unrelated code", async (t) => {
  const { root, file, text } = await fixture(t);
  const before = (
    text.replace("default: 10", "default: /* keep */ 10") + "\nthrow Error('must never execute');\n"
  ).replaceAll("\n", "\r\n");
  writeFileSync(file, before);
  const draft = openFields(root);
  assert.equal(fieldPatch(root, draft), "");
  draft.groups[1].items[0].field.default = 4;
  assert.equal(
    applyPatch(before, fieldPatch(root, draft)),
    before.replace("/* keep */ 10", "/* keep */ 4"),
  );
  assert.equal(readFileSync(file, "utf8"), before);
});
test("reorder, four additions, options and bounds survive parsing", async (t) => {
  const { root, file, text } = await fixture(t);
  const draft = openFields(root);
  const list = draft.groups[0].items;
  list.reverse();
  list[0].field.options[1].value = "changed";
  const added = [
    { type: "number", default: -1, min: -3 },
    { type: "text", default: "한글", required: true },
    { type: "select", options: [{ value: "x", label: "common.auto" }], default: "x" },
    { type: "toggle", default: true },
  ].map((field) => ({
    ...field,
    label: "common.enabled",
    id: field.type,
    binding: { key: field.type, path: [field.type] },
  }));
  for (const field of added) list.push({ index: null, field });
  draft.groups[1].items[1].field.required = true;
  draft.groups[1].items[1].field.default = 'a\\"b';
  writeFileSync(file, applyPatch(text, fieldPatch(root, draft)));
  const { categories } = definition(file);
  assert.deepEqual(
    structuredClone(categories[0].items),
    list.map((x) => x.field),
  );
  assert.equal(categories[1].items[1].required, true);
});
test("reject invalid defaults, missing translations, duplicate targets, moves and changed source", async (t) => {
  const { root, file, text } = await fixture(t);
  const draft = openFields(root);
  function reject(patch, pattern) {
    const m = structuredClone(draft);
    patch(m.groups[1].items);
    assert.throws(() => fieldPatch(root, m), pattern);
  }
  reject((items) => (items[0].field.default = 101), /Invalid default/);
  reject((items) => (items[1].field.label = "missing"), /번역 키/);
  reject((items) => (items[0].field.binding.path = ["other"]), /읽기 전용/);
  reject(
    (items) => items.push({ index: null, field: { ...items[1].field, id: "other" } }),
    /Duplicate target/,
  );
  reject(
    (items) => items.push({ index: null, field: { ...items[0].field, binding: undefined } }),
    /binding/,
  );
  reject((items) => items.pop(), /삭제/);
  writeFileSync(file, text + "\n");
  assert.throws(() => fieldPatch(root, draft), /원본이 변경/);
});
test("renderer and repeat positions locked, dynamic definitions never evaluated", async (t) => {
  const { root, file, settings, text } = await fixture(t);
  const old = openFields(root);
  writeFileSync(
    settings,
    readFileSync(settings, "utf8").replace("renderers = {}", "renderers = { limit() {} }"),
  );
  assert.throws(() => fieldPatch(root, old), /원본이 변경/);
  const draft = openFields(root);
  assert.equal(draft.groups[1].items[0].reason, "사용자 렌더러");
  draft.groups[1].items.reverse();
  assert.throws(() => fieldPatch(root, draft), /읽기 전용/);
  writeFileSync(file, readFileSync("docs/replay/definition.mjs"));
  const repeated = openFields(root);
  assert.equal(fieldPatch(root, repeated), "");
  repeated.groups[1].items[0].field.default = 3;
  assert.throws(() => fieldPatch(root, repeated), /읽기 전용/);
  writeFileSync(file, text.replace("default: 10", "default: 5 + 5"));
  assert.throws(() => openFields(root), /읽기 전용/);
});
test("local endpoint needs opt-in and same-origin JSON for patches", async (t) => {
  const { root } = await fixture(t);
  for (const fields of [false, true]) {
    const server = await serve({ entry: root, fields, port: 0 });
    try {
      const url = server.url + "fields.json";
      const response = await fetch(url);
      assert.equal(response.status, fields ? 200 : 404);
      for (const origin of ["https://example.org", "null", undefined]) {
        const headers = { "Content-Type": "application/json" };
        if (origin) headers.origin = origin;
        assert.equal((await fetch(url, { method: "POST", headers, body: "{}" })).status, 403);
      }
    } finally {
      await server.close();
    }
  }
});

test("late renderer and host schema assignments block patches", async (t) => {
  const { root, settings } = await fixture(t);
  const original = readFileSync(settings, "utf8");
  writeFileSync(settings, original + "\nconst alias=renderers;alias.limit=()=>null;");
  assert.throws(() => openFields(root), /읽기 전용.*renderers/);
  writeFileSync(settings, original);
  const host = join(root, "index.js");
  writeFileSync(
    host,
    readFileSync(host, "utf8").replace(
      "const hostOnly = {};",
      "const hostOnly = {}; Object.assign(hostOnly,{count:z.number()});",
    ),
  );
  assert.throws(() => openFields(root), /읽기 전용.*hostOnly/);
});

test("shutdown cancels a field patch with an unfinished body", { timeout: 15000 }, async (t) => {
  const { root, file, text } = await fixture(t);
  const server = await serve({ entry: root, fields: true, port: 0 });
  const req = request(server.url + "fields.json", {
    method: "POST",
    headers: {
      Origin: new URL(server.url).origin,
      "Content-Type": "application/json",
      Expect: "100-continue",
    },
  });
  t.after(async () => {
    req.destroy();
    await server.close();
  });
  const signal = AbortSignal.timeout(10000);
  const accepted = once(req, "continue", { signal });
  req.flushHeaders();
  await accepted;
  req.write("{");
  const socket = req.socket;
  const socketErrors = [];
  // A reset can reach the socket before close, which rejects events.once(socket, "close").
  socket.on("error", (error) => socketErrors.push(error));
  const closed = new Promise((resolve) => socket.once("close", resolve));
  const interrupted = once(req, "error", { signal });
  await server.close();
  const [[error]] = await Promise.all([interrupted, closed]);
  assert.equal(socket.destroyed, true);
  for (const cause of socketErrors) assert.equal(cause.code, "ECONNRESET");
  assert.equal(error.code, "ECONNRESET");
  assert.equal(readFileSync(file, "utf8"), text);
});

test("preview matches the CLI on the applied patch and discards stale impact", async (t) => {
  const { root, file, text } = await fixture(t);
  const server = await serve({ entry: root, fields: true, port: 0 });
  t.after(() => server.close());
  const url = server.url + "fields.json";
  const draft = await (await fetch(url)).json();
  const post = () =>
    fetch(url, {
      method: "POST",
      headers: { origin: new URL(url).origin, "content-type": "application/json" },
      body: JSON.stringify(draft),
    });
  assert.deepEqual(await (await post()).json(), { patch: "", impact: null });
  const limit = draft.groups[1].items[0].field;
  limit.max = 20;
  limit.default = 20;
  draft.groups[0].items[0].field.label = "settings.limit";
  draft.groups[0].items[1].field.options[1].value = "private-choice";
  const response = await post();
  assert.equal(response.status, 200);
  const { patch, impact } = await response.json();
  assert.equal(readFileSync(file, "utf8"), text);
  assert.ok(!JSON.stringify(impact).includes("private-choice"));
  const after = join(root, "after.mjs");
  writeFileSync(after, applyPatch(text, patch));
  const cli = spawnSync(
    process.execPath,
    ["bin/dslyx.mjs", "schema", "diff", file, after, "--json"],
    { encoding: "utf8" },
  );
  assert.equal(cli.status, 1, cli.stderr);
  const report = JSON.parse(cli.stdout);
  assert.deepEqual(impact.counts, { high: 2, inherited: 1, compatible: 1, display: 1, review: 0 });
  assert.deepEqual(impact, {
    status: report.status,
    counts: report.counts,
    changes: report.changes.map((change) => ({
      risk: change.risk,
      code: change.code,
      id: change.after.id,
    })),
  });
  writeFileSync(file, text + "\n");
  const stale = await post();
  assert.equal(stale.status, 400);
  const body = await stale.json();
  assert.deepEqual(Object.keys(body), ["error"]);
  assert.match(body.error, /원본이 변경/);
});

for (const eol of ["\n", "\r\n"]) {
  test("choice origins, impact and reversible git patch " + JSON.stringify(eol), async (t) => {
    const { root, file, text } = await fixture(t);
    const source = text
      .replace('value: "manual"', "value: /* manual */ 'manual'")
      .replaceAll("\n", eol);
    writeFileSync(file, source);
    const draft = openFields(root);
    const { field, origins } = draft.groups[0].items[1];
    const codes = () => previewFields(root, draft).impact.changes.map((c) => c.code);
    field.options.reverse();
    origins.reverse();
    assert.deepEqual(codes(), ["option-presentation"]);
    field.options.unshift({ value: "third", label: "common.auto" });
    origins.unshift(null);
    assert.deepEqual(codes(), ["options-added"]);
    function roundTrip() {
      const patch = fieldPatch(root, draft);
      const apply = (...args) => {
        const r = spawnSync("git", ["apply", ...args, "-"], {
          cwd: root,
          input: patch,
          encoding: "utf8",
        });
        assert.equal(r.status, 0, r.stderr);
      };
      apply();
      assert.deepEqual(structuredClone(definition(file).categories[0].items[1]), field);
      const output = readFileSync(file, "utf8");
      assert.equal(output.split(eol).join("").includes("\n"), false);
      apply("-R");
      assert.equal(readFileSync(file, "utf8"), source);
      return output;
    }
    assert.match(roundTrip(), /third[^\n]*\r?\n +\{ value: \/\* manual \*\/ 'manual'/);
    field.options.splice(0, 1);
    origins.splice(0, 1);
    field.options[0].value = "revised";
    assert.deepEqual(codes().sort(), ["options-added", "options-removed"]);
    field.options.pop();
    origins.pop();
    assert.throws(() => fieldPatch(root, draft), /기본값/);
    field.default = "revised";
    assert.match(roundTrip(), /value: \/\* manual \*\/ "revised"/);
  });
}

test("invalid choices and forged origins cannot produce a patch", async (t) => {
  const { root, file, text } = await fixture(t);
  const draft = openFields(root);
  function reject(change, error) {
    const next = structuredClone(draft);
    const item = next.groups[0].items[1];
    change(item.field.options, item.origins);
    assert.throws(() => fieldPatch(root, next), error);
  }
  reject((o) => o.splice(0), /선택지/);
  reject((o) => (o[1].value = "auto"), /unique/);
  reject((o) => (o[1].label = "absent"), /번역 키/);
  reject((o, ids) => {
    o.reverse();
    ids[0] = 1;
  }, /원본/);
  reject((o, ids) => {
    o.reverse();
    ids[0] = 9;
  }, /원본/);
  writeFileSync(file, text.replace("options: [", "options: [ // shared"));
  const fixed = openFields(root);
  const item = fixed.groups[0].items[1];
  assert.ok(item.fixedOptions);
  item.field.options[1].value = "edited";
  assert.match(applyPatch(readFileSync(file, "utf8"), fieldPatch(root, fixed)), /\/\/ shared/);
  item.fixedOptions = false;
  item.origins.reverse();
  item.field.options.reverse();
  assert.throws(() => fieldPatch(root, fixed), /주석/);
});
