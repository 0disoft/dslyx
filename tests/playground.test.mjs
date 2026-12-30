import { test } from "node:test";
import assert from "node:assert/strict";
import { parseState, encode, scenarios } from "../playground/state.mjs";
import { makeModel, scenarioForm } from "../playground/sample.mjs";
import { serve } from "../playground/server.mjs";

test("a URL describes only the reproducible, bounded display state", () => {
  const fallback = parseState("");
  assert.deepEqual(
    parseState("#width=-9&example=constructor&locale=test&theme=auto&scenario=__proto__"),
    fallback,
  );
  assert.deepEqual(parseState("#example=custom&width=9999"), fallback);
  assert.equal(parseState("#example=custom", true).example, "custom");
  for (const scenario of Object.keys(scenarios)) {
    const choice = { example: "breeder", locale: "hi", theme: "dark", width: 360, scenario };
    assert.deepEqual(parseState("#" + encode(choice)), choice);
  }
});

test("scenario replay always starts at the same revision without a saved draft", async () => {
  for (const scenario of Object.keys(scenarios)) {
    const a = makeModel(scenario);
    const initial = a.getSnapshot();
    a.set("enabled", false);
    if (scenario === "readonly") assert.equal(a.getSnapshot().changes.length, 0);
    else if (scenario === "error" || scenario === "conflict") {
      assert.equal(await a.save(), false);
      const state = a.getSnapshot();
      assert.equal(state.conflict, scenario === "conflict");
      if (state.conflict) assert.ok(a.rebase(state.currentRevision));
      assert.ok(await a.save());
    }
    a.dispose();
    const b = makeModel(scenario);
    assert.deepEqual(b.getSnapshot(), initial);
    b.dispose();
  }
});

test("local preview serves built assets only and denies frame network access", async (t) => {
  const server = await serve({ port: 0 });
  t.after(() => server.close());
  const get = (path, init) => fetch(server.url + path, init);
  const frame = await get("preview");
  assert.match(frame.headers.get("content-security-policy"), /connect-src 'none'/);
  assert.match(frame.headers.get("content-security-policy"), /sandbox allow-scripts/);
  assert.equal((await get("package.json")).status, 404);
  assert.equal((await get("shell.js", { method: "POST" })).status, 403);
  assert.equal(
    (await get("preview.js", { headers: { Origin: "https://example.invalid" } })).status,
    403,
  );
  assert.equal((await get("preview.js")).status, 200);
  for (const [file, dest] of [["preview.js", "script"], ["preview.css", "style"]]) {
    const headers = { Origin: "null", "Sec-Fetch-Dest": dest };
    const asset = await get(file, { mode: "no-cors", headers });
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get("access-control-allow-origin"), null);
    assert.equal((await get(file, { headers })).status, 403);
    for (const other of ["shell.js", "events", "fields.json", "preview"])
      assert.equal((await get(other, { mode: "no-cors", headers })).status, 403);
  }
});

async function events(t, server, cleanup) {
  const stream = await fetch(server.url + "events", { signal: AbortSignal.timeout(12000) });
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  t.after(async () => {
    try {
      await reader.cancel();
    } finally {
      await server.close();
      cleanup();
    }
  });
  let buffer = "";
  async function next(matches) {
    for (;;) {
      while (!buffer.includes("\n\n")) {
        const { value, done } = await reader.read();
        assert.equal(done, false);
        buffer += value;
      }
      const end = buffer.indexOf("\n\n");
      const event = JSON.parse(buffer.slice(6, end));
      buffer = buffer.slice(end + 2);
      if (matches(event)) return event;
    }
  }
  return next;
}

test("recovering an identical bundle clears the error without resetting the preview", async (t) => {
  const { mkdtempSync, writeFileSync, renameSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "dslyx-watch-"));
  const entry = join(root, "example.jsx");
  // A watcher must see one completed edit, never an intermediate empty file.
  function replaceEntry(content) {
    writeFileSync(entry + ".next", content);
    renameSync(entry + ".next", entry);
  }
  const source = "export default function Example(){ return <p>Draft</p> }";
  replaceEntry(source);
  const server = await serve({ entry, port: 0 });
  const next = await events(t, server, () => rmSync(root, { recursive: true, force: true }));
  await next(() => true);
  replaceEntry("export default (");
  const broken = await next((event) => event.issue);
  replaceEntry(source);
  const restored = await next((event) => !event.issue);
  assert.equal(restored.revision, broken.revision);
  replaceEntry(source.replace("Draft", "Changed"));
  const changed = await next((event) => event.revision > restored.revision);
  assert.equal(changed.revision, restored.revision + 1);
});

test("the common time scale covers both peak windows of every provider", async () => {
  const { rates, nextBoundary } = await import("../playground/peak.mjs");
  assert.equal(rates.length, 12);
  assert.equal(nextBoundary(rates[0], 600), "13:00");
  assert.equal(nextBoundary(rates[0], 780), "16:00");
  assert.equal(nextBoundary(rates[0], 1140), "10:00 (+1)");
  assert.equal(nextBoundary(rates[10], 1435), "24:00");
  for (const { periods, mult, next } of rates) {
    const [[start, end], [second, finish]] = periods;
    assert.ok(start < end && end <= second && second < finish && finish <= 24);
    assert.equal(mult > 1, start * 60 <= 560 && 560 < end * 60);
    assert.equal(next, mult > 1 ? end : start);
  }
});

test("all Playground locales supply the same panel labels and use known message keys", async () => {
  const { sampleCopy } = await import("../playground/sample-copy.mjs");
  const { languages } = await import("../src/messages.mjs");
  const { messages: defaults, ...labels } = sampleCopy.en;
  for (const { id } of languages) {
    const { messages = {}, ...localized } = sampleCopy[id];
    assert.deepEqual(Object.keys(localized).sort(), Object.keys(labels).sort(), id);
    for (const key of Object.keys(messages))
      assert.ok(Object.hasOwn(defaults, key), id + ":" + key);
    for (const text of [...Object.values(localized), ...Object.values(messages)])
      assert.ok(typeof text === "string" && text.trim(), id);
  }
});

test("project saves preserve other overrides and restore each field's own default", async () => {
  const form = scenarioForm("normal", { enabled: false, mode: "auto", limit: 10 });
  const first = form.getSnapshot();
  assert.equal(
    await form.mutate(
      [
        { op: "set", path: ["enabled"], value: true },
        { op: "set", path: ["limit"], value: 42 },
      ],
      1,
    ),
    true,
  );
  assert.deepEqual(first.user, {});
  assert.equal(await form.mutate([{ op: "unset", path: ["limit"] }], 1), false);
  assert.equal(await form.mutate([{ op: "unset", path: ["limit"] }], 2), true);
  assert.deepEqual(form.getSnapshot().user, { enabled: true });
  assert.deepEqual(form.getSnapshot().value, { enabled: true, mode: "auto", limit: 10 });
});

test("consumer cases are unique and replay only bounded display conditions", async () => {
  const { visualCases } = await import("../playground/visual.mjs");
  const cases = visualCases();
  assert.equal(cases.length, 120);
  assert.equal(new Set(cases.map((item) => item.id)).size, 120);
  for (const { state, hash } of cases) {
    assert.deepEqual(parseState(hash + "&draft=private", true), state);
    assert.equal(state.stress === "long", state.width === 320);
  }
  assert.equal(parseState("#stress=private", true).stress, undefined);
  assert.equal(parseState("#stress=long").stress, undefined);
});

test("surface identifiers distinguish shared ids and preserve previous URLs", () => {
  const legacy = "example=custom&locale=ko&width=760&theme=light&scenario=normal";
  assert.equal(encode(parseState(legacy, true)), legacy);
  for (const surface of [
    "list",
    "custom",
    "kit",
    "sidebar:work",
    "settings:work",
    "composer:work",
    "missing",
  ]) {
    const state = parseState(legacy + "&surface=" + surface, true);
    assert.equal(state.surface, surface);
    assert.deepEqual(parseState(encode(state), true), state);
  }
  for (const hash of [
    "surface=../private",
    "surface=/tmp/test",
    "example=peak&surface=list",
    "surface=",
  ])
    assert.equal(parseState(hash, true).surface, undefined);
  assert.equal(parseState("surface=kit").surface, undefined);
});

test("opt-in generation watches directories, reports conflicts and recovers without rewriting edits", async (t) => {
  const { mkdtempSync, writeFileSync, readFileSync, renameSync, mkdirSync, rmSync } =
    await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "dslyx-live-"));
  const write = (file, body) => writeFileSync(join(root, file), body);
  write(
    "package.json",
    JSON.stringify({ name: "dsh-live", type: "module", dslyx: { surfaces: true } }),
  );
  const view = "export const meta={};export default function View(){return null}";
  mkdirSync(join(root, "surfaces/first"), { recursive: true });
  write("surfaces/first/composer.tsx", view);
  const server = await serve({ entry: root, generate: true, port: 0 });
  const next = await events(t, server, () => rmSync(root, { recursive: true, force: true }));
  const start = await next((e) => !e.issue);
  const output = "dslyx/surfaces.mjs";
  const read = () => readFileSync(join(root, output), "utf8");
  assert.match(read(), /first/);
  renameSync(join(root, "surfaces/first"), join(root, "surfaces/second"));
  const renamed = await next((e) => !e.issue && e.revision > start.revision);
  assert.match(read(), /second/);
  const generated = read();
  write(output, generated + "// manual");
  await next((e) => e.issue.includes("unowned"));
  assert.equal(read(), generated + "// manual");
  write(output, generated);
  await next((e) => !e.issue);
  rmSync(join(root, "surfaces/second"), { recursive: true });
  await next((e) => !e.issue && e.revision > renamed.revision);
  assert.doesNotMatch(read(), /second/);
  mkdirSync(join(root, "surfaces/new"));
  write("surfaces/new/composer.tsx", view);
  await next((e) => !e.issue && read().includes("surfaces/new"));
});

test("scenario writes keep inherited names local to each settings snapshot", async () => {
  const form = scenarioForm("normal", { rows: { existing: { score: 3 } } });
  const path = ["rows", "toString", "score"];
  assert.equal(await form.mutate([{ op: "set", path, value: 7 }], 1), true);
  const { value, user, base } = form.getSnapshot();
  assert.deepEqual(value.rows, { existing: { score: 3 }, toString: { score: 7 } });
  assert.deepEqual(user.rows, { toString: { score: 7 } });
  assert.equal(Object.hasOwn(base.rows, "toString"), false);
});

test("nested objects cannot bypass storage key checks or publish a partial batch", async () => {
  const form = scenarioForm("normal", { enabled: false, rows: {} });
  const initial = form.getSnapshot();
  let notifications = 0;
  const stop = form.subscribe(() => notifications++);
  for (const key of ["__proto__", "constructor", "prototype"]) {
    await assert.rejects(form.mutate([
      { op: "set", path: ["enabled"], value: true },
      { op: "set", path: ["rows"], value: { A: { [key]: {} } } },
    ], 1), /Invalid storage path/);
    assert.equal(form.getSnapshot(), initial);
    assert.equal(notifications, 0);
  }
  stop();
});

test("the first watched build exposes syntax errors and recovers after a fix", async (t) => {
  const { mkdtempSync, writeFileSync, renameSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "dslyx-initial-"));
  const entry = join(root, "initial.jsx");
  writeFileSync(entry, "export default (");
  const server = await serve({ entry, port: 0 });
  const next = await events(t, server, () => rmSync(root, { recursive: true, force: true }));
  const first = await next(() => true);
  assert.equal(first.revision, 0);
  assert.match(first.issue, /initial\.jsx/);
  assert.match(await (await fetch(server.url)).text(), /wait\.js/);
  writeFileSync(entry + ".next", "export default function Example(){ return <p>Recovered</p> }");
  renameSync(entry + ".next", entry);
  const fixed = await next((event) => !event.issue);
  assert.equal(fixed.revision, 1);
  assert.match(await (await fetch(server.url + "preview.js")).text(), /Recovered/);
});

test("dev catalog errors identify malformed files without echoing their contents", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { mkdirSync, mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "dslyx-catalog-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function checkError(file) {
    const result = spawnSync(process.execPath, ["bin/dslyx.mjs", "dev", root, "--port", "0"], {
      encoding: "utf8", timeout: 10000,
    });
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes(file + ":"));
    assert.match(result.stderr, /Invalid JSON/);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE/);
  }
  const manifest = join(root, "package.json");
  writeFileSync(manifest, '{"name":"demo","private":PRIVATE_MARKER}');
  checkError("package.json");
  writeFileSync(manifest, '{"name":"demo","dslyx":{"surfaces":true}}');
  mkdirSync(join(root, "dslyx"));
  writeFileSync(join(root, "dslyx/surfaces.mjs"), 'export const surfaces = [{"label":PRIVATE_MARKER}];');
  checkError("dslyx/surfaces.mjs");
});
