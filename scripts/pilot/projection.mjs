// Experimental only: one fixed repeat group per profile, built-in controls.
export function projection(partial, groups, onExpand = () => {}) {
  const owners = new Map();
  for (const group of groups) {
    owners.set(group.repeat.order, group.id);
    for (const item of group.items) owners.set(item.binding.key, group.id);
  }
  const cache = new Map();
  let previous = new Map(),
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
    const current = new Map();
    for (const change of view.changes) {
      const owner = owners.get(change.target?.key);
      if (!owner) invalidate();
      else {
        const prior = previous.get(change.id);
        if (
          !prior ||
          prior.owner !== owner ||
          prior.inherit !== change.inherit ||
          !Object.is(prior.after, change.after)
        )
          cache.delete(owner);
        current.set(change.id, { owner, inherit: change.inherit, after: change.after });
      }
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
    for (const [id, prior] of previous) if (!current.has(id)) cache.delete(prior.owner);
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
