// Host notifications and write responses advance the same revision.
export function callbackState(initial, check) {
  let view = initial;
  const listeners = new Set();
  function accept(next) {
    check(next);
    if (next.revision <= view.revision) return false;
    view = next;
    for (const listener of listeners) listener();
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
