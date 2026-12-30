import { test } from "node:test";
import assert from "node:assert/strict";
import { monitorForm, appendEvent, subscribeDiagnostics } from "../playground/diagnostics.mjs";
import { scenarioForm } from "../playground/sample.mjs";
import { createFlatEditor } from "../src/settings.mjs";

const secret = "fake-token-999";
const op = { op: "set", path: [secret], value: secret };
function setup(scenario, send, clock) {
  const base = scenarioForm(scenario, { [secret]: true });
  const monitor = monitorForm(base, clock);
  const editor = createFlatEditor({
    form: monitor.form,
    fields: [{ id: secret, type: "toggle", label: secret }],
  });
  const events = [];
  const stop = monitor.start(editor, send ?? ((event) => events.push(event)));
  return { events, editor, stop };
}
for (const [scenario, result, status] of [
  ["normal", "accepted", "ready"],
  ["empty", "accepted", "ready"],
  ["slow", "accepted", "ready"],
  ["error", "refused", "failed"],
  ["conflict", "refused", "conflict"],
  ["readonly", null, "readonly"],
]) {
  test("save diagnostics separate transport and editor: " + scenario, async () => {
    const { editor, events, stop } = setup(scenario);
    try {
      editor.set(secret, false);
      const pending = editor.save();
      if (scenario === "slow") {
        await Promise.resolve();
        assert.ok(events.some((e) => e.kind === "request"));
        assert.ok(!events.some((e) => e.kind === "result"));
      }
      await pending;
      const request = events.filter((e) => e.kind === "request");
      assert.equal(request.length, result ? 1 : 0);
      assert.equal(events.findLast((e) => e.kind === "editor").state, status);
      assert.equal(events.filter((e) => e.kind === "result").length, result ? 1 : 0);
      if (result) {
        const response = events.find((e) => e.kind === "result");
        assert.equal(response.result, result);
        assert.equal(response.request, request[0].request);
        assert.equal(request[0].requested, 1);
        assert.equal(request[0].observed, 1);
        assert.equal(response.observed, scenario === "error" ? 1 : 2);
        if (response.observed === 2)
          assert.ok(
            events.some(
              (e) =>
                e.kind === "snapshot" &&
                e.observed === 2 &&
                e.seq > request[0].seq &&
                e.seq < response.seq,
            ),
          );
      }
      assert.equal(editor.getSnapshot().conflict, status === "conflict");
      assert.ok(!JSON.stringify(events).includes(secret));
      assert.deepEqual(
        events.map((e) => e.seq),
        events.map((_, i) => i + 1),
      );
    } finally {
      stop();
      editor.dispose();
    }
  });
}
test("disabled monitoring has no subscriptions; cleanup is idempotent and late results are discarded", async () => {
  let count = 0,
    resolve;
  const base = {
    getSnapshot: () => ({ revision: 1 }),
    subscribe() {
      count++;
      return () => count--;
    },
    mutate: () => new Promise((done) => (resolve = done)),
  };
  const monitor = monitorForm(base);
  const editor = { ...base, getSnapshot: () => ({ status: "ready", writable: true, changes: [] }) };
  assert.equal(subscribeDiagnostics(monitor, editor, null), undefined);
  assert.equal(count, 0);
  const rows = [];
  const stop = monitor.start(editor, (event) => rows.push(event));
  assert.equal(count, 2);
  const promise = monitor.form.mutate([op], 1);
  stop();
  stop();
  assert.equal(count, 0);
  rows.length = 0;
  const dispose = monitor.start(editor, (event) => rows.push(event));
  resolve(true);
  assert.equal(await promise, true);
  assert.deepEqual(
    rows.map((r) => r.kind),
    ["snapshot", "editor"],
  );
  assert.equal(rows[0].seq, 1);
  dispose();
  assert.equal(count, 0);
});
test("observer failures do not change accepted writes or editor disposal", async () => {
  for (const failure of ["sink", "clock"]) {
    const fail = () => {
      throw Error(secret);
    };
    const { editor, stop } = setup(
      "normal",
      failure === "sink" ? fail : undefined,
      failure === "clock" ? fail : undefined,
    );
    editor.set(secret, false);
    await editor.save();
    assert.equal(editor.getSnapshot().changes.length, 0);
    assert.equal(editor.getSnapshot().currentRevision, 2);
    stop();
    editor.dispose();
  }
});
test("exceptions retain identity, rejected promises stay rejected, and traces contain no raw payload", async () => {
  const error = Error(secret);
  let raised = true;
  const base = {
    getSnapshot: () => ({ revision: 1 }),
    subscribe: () => () => {
      throw error;
    },
    mutate() {
      if (raised) throw error;
      return Promise.reject(error);
    },
  };
  const monitor = monitorForm(base);
  const rows = [];
  const stop = monitor.start(
    {
      subscribe() {
        throw error;
      },
      getSnapshot() {
        throw error;
      },
    },
    (e) => rows.push(e),
  );
  assert.throws(
    () => monitor.form.mutate([op], 1),
    (e) => e === error,
  );
  raised = false;
  await assert.rejects(monitor.form.mutate([{ ...op, op: "unset" }], 1), (e) => e === error);
  assert.deepEqual(
    rows.filter((e) => e.kind === "result").map((e) => e.result),
    ["exception", "rejected"],
  );
  assert.deepEqual(
    rows.filter((e) => e.kind === "request").map((e) => [e.target, e.op]),
    [
      [1, "set"],
      [1, "unset"],
    ],
  );
  assert.ok(!JSON.stringify(rows).includes(secret));
  stop();
});
test("the shell only retains the last 500 sanitized events", () => {
  let rows = [];
  for (let seq = 1; seq <= 501; seq++)
    rows = appendEvent(rows, {
      seq,
      ms: seq,
      kind: "snapshot",
      observed: seq,
      value: secret,
      path: [secret],
      stack: secret,
    });
  assert.equal(rows.length, 500);
  assert.equal(rows[0].seq, 2);
  assert.equal(rows.at(-1).seq, 501);
  assert.ok(!JSON.stringify(rows).includes(secret));
  for (const bad of [
    { kind: "request", op: secret, target: 1 },
    { kind: "result", result: secret },
    { kind: "editor", state: secret },
    { kind: "snapshot", ms: secret },
  ])
    assert.equal(appendEvent(rows, { seq: 502, ms: 0, request: 1, ...bad }), rows);
});

test("diagnostics preserve pending and unavailable states at the sandbox boundary", () => {
  for (const state of ["saving", "unavailable"]) {
    const event = { kind: "editor", state, seq: 1, ms: 0, observed: 1 };
    assert.deepEqual(appendEvent([], event), [event]);
  }
});
