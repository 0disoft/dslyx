export const limit = 500;
const integer = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const operations = ["set", "unset"];
const results = ["accepted", "refused", "unknown", "rejected", "exception"];
const states = [
  "ready",
  "readonly",
  "unavailable",
  "draft",
  "saving",
  "conflict",
  "uncertain",
  "failed",
  "invalid",
];

// The sandbox runs project code. Reconstruct every event at the shell boundary.
export function cleanEvent(event) {
  if (!event || !integer(event.seq) || integer(event.ms) === null) return;
  const row = { seq: event.seq, ms: event.ms, kind: event.kind, observed: integer(event.observed) };
  if (event.kind === "snapshot") return row;
  if (event.kind === "editor" && states.includes(event.state))
    return { ...row, state: event.state };
  if (!integer(event.request)) return;
  const request = { ...row, request: event.request, requested: integer(event.requested) };
  if (event.kind === "request" && operations.includes(event.op) && integer(event.target))
    return { ...request, op: event.op, target: event.target };
  if (event.kind === "result" && results.includes(event.result))
    return { ...request, result: event.result };
}
export function appendEvent(rows, event) {
  const row = cleanEvent(event);
  if (!row || row.seq <= (rows.at(-1)?.seq ?? 0)) return rows;
  return [...rows.slice(1 - limit), row];
}
function safely(fn) {
  try {
    return fn();
  } catch {
    // Observers must never affect a write, notification or teardown.
  }
}
export function editorState(view) {
  if (view.status !== "ready") return "unavailable";
  if (!view.writable) return "readonly";
  if (view.pending) return "saving";
  if (view.uncertain) return "uncertain";
  if (view.conflict) return "conflict";
  if (view.failure) return "failed";
  if (Object.keys(view.errors ?? {}).length) return "invalid";
  return view.changes.length ? "draft" : "ready";
}

export function monitorForm(form, clock = () => performance.now()) {
  let current;
  function start(editor, send) {
    current?.stop();
    const aliases = new Map(),
      releases = [];
    let seq = 0,
      request = 0,
      target = 0,
      previous;
    const epoch = safely(clock);
    const emit = (detail) =>
      safely(() => {
        if (current !== session) return;
        const event = cleanEvent({
          seq: ++seq,
          ms: Math.max(0, Math.round(clock() - epoch)),
          observed: form.getSnapshot().revision,
          ...detail,
        });
        if (event) send(event);
      });
    const snapshot = () => emit({ kind: "snapshot" });
    const changed = () =>
      safely(() => {
        const state = editorState(editor.getSnapshot());
        if (state !== previous) {
          previous = state;
          emit({ kind: "editor", state });
        }
      });
    const session = {
      begin(ops, requested) {
        const id = ++request;
        for (const { op, path } of ops) {
          const key = JSON.stringify(path);
          if (!aliases.has(key)) {
            if (aliases.size >= limit) aliases.delete(aliases.keys().next().value);
            aliases.set(key, ++target);
          }
          emit({ kind: "request", request: id, requested, target: aliases.get(key), op });
        }
        return (result) => emit({ kind: "result", request: id, requested, result });
      },
      stop() {
        if (current !== session) return;
        current = undefined;
        aliases.clear();
        for (const release of releases) safely(release);
      },
    };
    current = session;
    for (const [store, notify] of [
      [form, snapshot],
      [editor, changed],
    ]) {
      const release = safely(() => store.subscribe(notify));
      if (typeof release === "function") releases.push(release);
      notify();
    }
    return session.stop;
  }
  function mutate(ops, revision) {
    if (!current) return form.mutate(ops, revision);
    const finish = safely(() => current.begin(ops, revision));
    let result;
    try {
      result = form.mutate(ops, revision);
    } catch (error) {
      finish?.("exception");
      throw error;
    }
    if (finish)
      safely(() =>
        Promise.resolve(result).then(
          (value) => finish(value === true ? "accepted" : value === false ? "refused" : "unknown"),
          () => finish("rejected"),
        ),
      );
    return result;
  }
  return { form: { ...form, mutate }, start };
}

export function subscribeDiagnostics(monitor, editor, session) {
  if (!session || !editor) return;
  return monitor.start(editor, (event) =>
    parent.postMessage({ type: "dslyx-diagnostic", session, event }, "*"),
  );
}
