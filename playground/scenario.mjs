import { bindings, put, putKey } from "../src/bindings.mjs";
export function settingsBase(categories) {
  const base = {};
  for (const { repeat } of categories)
    if (repeat) {
      base[repeat.rows] = {};
      base[repeat.order] = [];
    }
  const fields = categories.filter((c) => !c.repeat).flatMap((c) => c.items);
  bindings(fields);
  for (const field of fields) put(base, field.binding.path, field.default);
  return base;
}

export function scenarioForm(scenario, base, signal = undefined) {
  const initial = {
    status: "ready",
    revision: 1,
    base,
    value: { ...base },
    user: {},
    writable: scenario !== "readonly",
  };
  let attempt = 0;
  let current = initial;
  const listeners = new Set();
  function publish(next) {
    current = next;
    for (const listener of listeners) listener();
  }
  async function mutate(operations, revision) {
    if (!current.writable || revision !== current.revision) return false;
    attempt++;
    if (scenario === "slow")
      await new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        function stop() {
          clearTimeout(timer);
          reject(signal.reason);
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", stop);
          resolve(undefined);
        }, 1500);
        signal?.addEventListener("abort", stop, { once: true });
      });
    if (revision !== current.revision || (attempt === 1 && scenario === "error")) return false;
    const next = { ...current, revision: revision + 1 };
    if (attempt === 1 && scenario === "conflict") {
      publish(next);
      return false;
    }
    next.user = structuredClone(next.user);
    next.value = structuredClone(base);
    for (const op of operations) put(next.user, op.path, op.value, op.op === "unset");
    function overlay(target, user) {
      for (const key of Object.keys(user)) {
        const value = user[key];
        if (value && typeof value === "object" && !Array.isArray(value)) {
          const child = Object.hasOwn(target, key) ? target[key] : undefined;
          if (child == null) putKey(target, key, {});
          overlay(target[key], value);
        } else putKey(target, key, value);
      }
    }
    overlay(next.value, next.user);
    publish(next);
    return true;
  }
  return {
    getSnapshot: () => current,
    mutate,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
