import { visibleCategories } from "./pages.mjs";
import { orderId, canIssueRowKey } from "./rows.mjs";

// One cache per mounted built-in page. Values, errors and ownership remain live
// through Field's editor subscription. No host validation or writes are cached.
export function rowProjection(editor, store) {
  const groups = new Map();
  const owners = new Map();
  let language, writable, available;
  let elements = new WeakMap();
  function invalidate() {
    groups.clear();
    owners.clear();
    elements = new WeakMap();
  }
  function project(page, expand, view, changed) {
    const locale = store.getSnapshot();
    const canAdd = canIssueRowKey();
    if (
      locale !== language ||
      view.status !== "ready" ||
      view.uncertain ||
      view.writable !== writable ||
      canAdd !== available
    )
      invalidate();
    language = locale;
    writable = view.writable;
    available = canAdd;
    const locked = !writable || view.pending || view.conflict;
    if (!owners.size) {
      for (const group of page.categories)
        if (group.repeat) {
          owners.set(group.repeat.order, group);
          for (const item of group.items) owners.set(item.binding.key, group);
        }
    }
    const affected = new Set(view.changes.map((change) => owners.get(change.target.key)));
    const categories = [];
    const counts = new Map();
    for (const group of page.categories) {
      if (!group.repeat) {
        categories.push(...visibleCategories({ ...page, categories: [group] }, view.values));
        continue;
      }
      let entry = groups.get(group);
      // A revision alone cannot prove equality. Check membership, order and
      // removal rights even for a same-revision notification.
      const rows = editor.rows(group.id);
      if (
        !entry ||
        rows.length !== entry.rows.length ||
        rows.some(
          ({ key, removable }, i) =>
            key !== entry.rows[i].key || removable !== entry.rows[i].removable,
        )
      ) {
        const full = expand(group);
        entry = { rows, full, conditions: [full, ...full.items].filter((item) => item.when) };
        groups.set(group, entry);
      }
      const show = (item) =>
        Object.hasOwn(view.values, item.when) && Boolean(view.values[item.when]);
      if (!entry.flags || entry.conditions.some((item, i) => show(item) !== entry.flags[i])) {
        entry.flags = entry.conditions.map(show);
        entry.visible = visibleCategories({ ...page, categories: [entry.full] }, view.values)[0];
        entry.changed = undefined;
      }
      const visible = entry.visible;
      if (!visible) continue;
      categories.push(visible);
      if (!affected.has(group)) {
        entry.count = 0;
        entry.changed = undefined;
      } else if (entry.changed !== changed) {
        entry.count = Number(changed.has(orderId(group)));
        for (const item of visible.items) if (changed.has(item.id)) entry.count++;
        entry.changed = changed;
      }
      counts.set(visible, entry.count);
    }
    return {
      categories,
      counts,
      row(item, id, build) {
        const marked = changed.has(item.id);
        const disabled = !!item.toolbar && locked;
        const prior = elements.get(item);
        if (prior && prior.id === id && prior.marked === marked && prior.disabled === disabled)
          return prior.node;
        const node = build();
        elements.set(item, { id, marked, disabled, node });
        return node;
      },
    };
  }
  return { project, invalidate };
}
