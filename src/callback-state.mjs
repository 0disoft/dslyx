// Host notifications and write responses advance the same revision.
export function callbackState(initial, check) {
  let view = initial;
  const listeners = new Set();
  function accept(next) {
    check(next);
    if (next.revision <= view.revision) return false;
    view = next;
    // The revision is committed. A retry cannot notify skipped subscribers.
    const errors = [];
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length)
      throw new AggregateError(errors, "Form notification failed", { cause: errors[0] });
    return true;
  }
  return {
    snapshots: {
      accept,
      getSnapshot: () => view,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    canWrite(revision) {
      return view.writable && revision === view.revision;
    },
    confirms(snapshot, revision) {
      return snapshot?.revision === view.revision && view.revision > revision;
    },
  };
}
