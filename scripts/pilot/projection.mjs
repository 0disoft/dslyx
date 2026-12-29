// Experimental only: one fixed repeat group per profile, built-in controls.
export function projection(partial, groups, onExpand = () => {}) {
  const owners = new Map();
  for (const group of groups) {
    owners.set(group.repeat.order, group.id);
    for (const item of group.items) owners.set(item.binding.key, group.id);
  }
  const cache = new Map();
  let previous = new Set(),
    last,
    language;
  function invalidate() {
    cache.clear();
  }
  function wrap({ expand, renderItem, store }, editor) {
    if (!partial)
      return {
        expand(group) {
          onExpand(group.id);
          return expand(group);
        },
      };
    const view = editor.getSnapshot();
    const current = new Set();
    for (const change of view.changes) {
      const owner = owners.get(change.target?.key);
      if (!owner) invalidate();
      else current.add(owner);
    }
    // Conditional rows refer only to fields in their own group. The outer
    // SettingsPage still evaluates visibility, search and tab counts each render.
    if (
      !last ||
      last.currentRevision !== view.currentRevision ||
      view.status !== "ready" ||
      last.writable !== view.writable ||
      last.pending !== view.pending ||
      last.conflict !== view.conflict ||
      view.conflict ||
      view.uncertain
    )
      invalidate();
    for (const id of previous) cache.delete(id);
    for (const id of current) cache.delete(id);
    previous = current;
    last = view;
    return {
      expand(group) {
        const locale = store.getSnapshot();
        if (language !== locale) {
          invalidate();
          language = locale;
        }
        if (!cache.has(group.id)) {
          onExpand(group.id);
          cache.set(group.id, { expanded: expand(group), controls: new Map() });
        }
        return cache.get(group.id).expanded;
      },
      renderItem(props) {
        const controls = cache.get(props.category.id).controls;
        if (!controls.has(props.controlId)) controls.set(props.controlId, renderItem(props));
        return controls.get(props.controlId);
      },
    };
  }
  return { wrap, invalidate };
}
