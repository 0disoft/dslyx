import { rowPresent } from "./bindings.mjs";

const owns = (view, id) => Object.hasOwn(view.user, id);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const layer = (value, explicit) => Object.freeze({ value, explicit });

// Only permute shared slots. Insert local rows before their next surviving anchor.
function mergeOrder(latest, local, shared, removed, added, reorder) {
  const desired = local.filter((k) => shared.has(k));
  let slot = 0;
  const sequence = latest
    .filter((k) => !removed.has(k))
    .map((k) => (reorder && shared.has(k) ? desired[slot++] : k));
  const before = new Map();
  let anchor;
  for (let i = local.length - 1; i >= 0; i--) {
    const key = local[i];
    if (shared.has(key)) anchor = key;
    if (added.has(key)) {
      if (!before.has(anchor)) before.set(anchor, []);
      before.get(anchor).push(key);
    }
  }
  return sequence
    .flatMap((k) => [...(before.get(k) ?? []).reverse(), k])
    .concat((before.get(undefined) ?? []).reverse());
}

function rowChanged(original, view, group, key) {
  const root = group.repeat.rows;
  for (const layer of ["value", "user"]) {
    const a = original.source[layer]?.[root]?.[key] ?? {};
    const b = view.source[layer]?.[root]?.[key] ?? {};
    const keys = Object.keys(a);
    if (
      keys.length !== Object.keys(b).length ||
      keys.some((name) => !Object.hasOwn(b, name) || !Object.is(a[name], b[name]))
    )
      return true;
  }
  return false;
}

function describeRow(view, group, key) {
  const root = group.repeat.rows;
  const value = view.source.value[root][key],
    user = view.source.user?.[root]?.[key];
  return group.items
    .map((f) => {
      const name = f.binding.path[0];
      return (
        name +
        " = " +
        JSON.stringify(value[name] ?? f.default) +
        (Object.hasOwn(user ?? {}, name) ? " *" : "")
      );
    })
    .join("\n");
}

function planRows(index, original, view, local, add) {
  const { group, id, sequence: latest, owned } = index;
  const initial = JSON.parse(original.value[id]);
  const start = new Set(initial),
    live = index.members,
    wanted = new Set(local);
  const shared = new Set(initial.filter((k) => live.has(k) && wanted.has(k)));
  const common = initial.filter((k) => shared.has(k));
  const mine = local.filter((k) => shared.has(k)),
    theirs = latest.filter((k) => shared.has(k));
  const removals = new Map(),
    additions = new Map();
  for (const key of initial) {
    if (wanted.has(key) || !live.has(key)) continue;
    const a = describeRow(original, group, key),
      b = describeRow(view, group, key);
    removals.set(
      key,
      add(
        id,
        key,
        "remove",
        layer(a, true),
        null,
        layer(b, owned.has(key)),
        rowChanged(original, view, group, key) || !owned.has(key),
        owned.has(key),
      ),
    );
  }
  for (const key of local) {
    if (start.has(key)) continue;
    const collision = live.has(key);
    additions.set(
      key,
      add(
        id,
        key,
        "insert",
        null,
        layer(key, true),
        collision ? layer(describeRow(view, group, key), true) : null,
        collision,
        !collision,
      ),
    );
  }
  const order = !same(common, mine)
    ? add(
        id,
        undefined,
        "order",
        layer(original.value[id], owns(original, id)),
        layer(JSON.stringify(local), true),
        layer(view.value[id], owns(view, id)),
        !same(common, theirs) || owns(original, id) !== owns(view, id),
      )
    : undefined;
  return {
    additions,
    apply(keep, next) {
      const chosen = (map) => new Set([...map.keys()].filter((k) => keep(map.get(k))));
      const sequence = mergeOrder(
        latest,
        local,
        shared,
        chosen(removals),
        chosen(additions),
        order && keep(order),
      );
      if (same(sequence, latest)) next.delete(id);
      else next.set(id, { op: "set", path: [id], value: JSON.stringify(sequence) });
    },
  };
}

// Only the UI selection follows this token. Approval still requires the new item object.
const tokens = new WeakMap();
export const choiceToken = (item) => tokens.get(item) ?? item;

function sameSignature(current, prior) {
  return current.length === prior.length && current.every(
    (part, i) => (part === null || typeof part !== "object") && Object.is(part, prior[i]),
  );
}

export function planReview(
  form,
  view,
  changes,
  origins,
  uncertain,
  restoreId = undefined,
  previous = undefined,
  verifyOnly = false,
) {
  const continuity = new Map();
  const byId = new Map(changes.map((change) => [change.id, change]));
  const reusable = verifyOnly || (!uncertain && view.writable && previous?.revision === view.revision);
  // Compare the serialized row orders once per group, including during silent rechecks.
  const orderSignatures = new Map();
  function orderSignature(order) {
    if (!order) return undefined;
    if (!orderSignatures.has(order)) {
      const change = byId.get(order);
      const signature = [
        view.value[order],
        view.user[order],
        view.base[order],
        change?.initial,
        change?.after,
        change?.inherit,
        change?.overridden,
      ];
      const prior = reusable && previous.orderSignatures.get(order);
      orderSignatures.set(order, prior && sameSignature(signature, prior) ? prior : signature);
    }
    return orderSignatures.get(order);
  }
  const items = [],
    layouts = new Map(),
    fields = new Map();
  function add(
    id,
    row,
    kind,
    initial,
    draft,
    latest,
    required,
    canKeep = true,
    parent = undefined,
  ) {
    const item = Object.freeze({
      id,
      row,
      kind,
      initial,
      draft,
      latest,
      required: required || uncertain,
      canKeep,
      parent,
    });
    const order = form.rows?.cells.get(id)?.index.id ?? (form.rows?.order(id) ? id : undefined);
    const target = form.targets.get(id);
    const parentToken = parent && choiceToken(parent);
    const signature = [
      kind,
      item.required,
      canKeep,
      initial?.value,
      initial?.explicit,
      draft?.value,
      draft?.explicit,
      latest?.value,
      latest?.explicit,
      view.base[id],
      view.user[id],
      id === restoreId,
    ];
    const layout = orderSignature(order);
    if (kind === "remove" || kind === "insert") {
      // The display string omits unknown properties that removal would also delete.
      const root = form.rows.layout(id).group.repeat.rows;
      for (const name of ["base", "value", "user"]) {
        const record = view.source[name]?.[root]?.[row];
        const keys = Object.keys(record ?? {}).sort();
        signature.push(record !== undefined, keys.length);
        for (const key of keys) signature.push(key, record[key]);
      }
    }
    const key = JSON.stringify([id, row]);
    const prior = reusable && previous.continuity.get(key);
    const token =
      prior &&
      target &&
      target === prior.target &&
      parentToken === prior.parentToken &&
      layout === prior.layout &&
      sameSignature(signature, prior.signature)
        ? prior.token
        : {};
    tokens.set(item, token);
    continuity.set(key, { target, parentToken, layout, signature, token });
    items.push(item);
    return item;
  }
  for (const change of changes) {
    const { id, after } = change;
    const index = form.rows?.layout(id);
    if (!index) continue;
    if (id === restoreId) {
      // An order inverse is valid only against the exact saved order.
      const compatible =
        change.initial === view.value[id] &&
        change.overridden === owns(view, id) &&
        (!change.inherit || origins.get(id).base[id] === view.base[id]);
      const item = add(
        id,
        undefined,
        "order",
        layer(change.initial, change.overridden),
        layer(after, !change.inherit),
        layer(view.value[id], owns(view, id)),
        !compatible,
        compatible,
      );
      layouts.set(id, {
        additions: new Map(),
        apply(keep, next) {
          if (!keep(item)) next.delete(id);
        },
      });
      continue;
    }
    layouts.set(id, planRows(index, origins.get(id), view, JSON.parse(after), add));
  }
  for (const { id, initial, overridden, after, before, inherit, target } of changes) {
    if (layouts.has(id)) continue;
    const cell = form.rows?.cells.get(id);
    const layout = cell && layouts.get(cell.index.id);
    const insertion = layout?.additions.get(cell.key);
    const gone = cell
      ? insertion
        ? !insertion.canKeep
        : !cell.index.members.has(cell.key)
      : !rowPresent(view.source.value, form.byId.get(id).binding);
    const explicit = owns(view, id);
    const changed = !Object.is(initial, before) || explicit !== overridden;
    const inherited =
      explicit !== overridden ||
      (inherit && (changed || !Object.is(origins.get(id), view.base[id])));
    const kind = gone ? "missing" : inherited ? "inheritance" : changed ? "field" : "independent";
    const item = add(
      id,
      target.row,
      kind,
      layer(initial, overridden),
      layer(after, !inherit),
      gone ? null : layer(before, explicit),
      kind !== "independent",
      !gone,
      insertion,
    );
    fields.set(id, { item, insertion });
  }
  return {
    revision: !uncertain && view.writable ? view.revision : undefined,
    continuity,
    orderSignatures,
    items: Object.freeze(items),
    resolve(draft, decisions) {
      if (!Array.isArray(decisions) || decisions.length !== items.length) return;
      const actions = new Map();
      for (const decision of decisions) {
        if (!decision || !["keep", "discard"].includes(decision.action)) return;
        actions.set(decision.item, decision.action);
      }
      const keep = (item) => actions.get(item) === "keep";
      if (items.some((item) => !actions.has(item) || (!item.canKeep && keep(item)))) return;
      const next = new Map(draft);
      for (const [id, { item, insertion }] of fields) {
        if (!keep(item)) next.delete(id);
        else if (insertion && !keep(insertion)) return;
      }
      for (const layout of layouts.values()) layout.apply(keep, next);
      return next;
    },
  };
}
