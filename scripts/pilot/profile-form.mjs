// The generated test plugin embeds this function without module dependencies.
export function profileForm(raw, batches = [], parents = ["a", "b"]) {
  const paths = new Map();
  const identities = new Map();
  let unconfirmed = -1;
  const retired = new Set();
  for (const parent of parents) {
    for (const key of ["rules", "order"]) paths.set(parent + key, ["profiles", parent, key]);
  }

  function inspect(view) {
    for (const parent of parents) {
      const profile = view.value.profiles[parent];
      if (!profile) {
        if (identities.has(parent)) retired.add(parent);
        continue;
      }
      const generation = profile.generation;
      if (!generation || typeof generation !== "string") return false;
      if (identities.has(parent) && identities.get(parent) !== generation) retired.add(parent);
      identities.set(parent, generation);
    }
    return true;
  }

  function project(layer, effective = false) {
    const flat = {};
    for (const [id, [, parent, key]] of paths) {
      if (retired.has(parent) || (effective && !layer.profiles[parent])) {
        // An empty live sequence lets the editor review removed cells without
        // invalidating drafts for a surviving sibling. Never persist this projection.
        if (effective) flat[id] = key === "rules" ? {} : [];
        continue;
      }
      const value = layer?.profiles?.[parent]?.[key];
      if (value !== undefined) flat[id] = value;
    }
    return flat;
  }

  return {
    subscribe: (fn) => raw.subscribe(fn),
    getSnapshot() {
      const view = raw.getSnapshot();
      if (view.status !== "ready") return view;
      if (!inspect(view)) return { ...view, writable: false, status: "unavailable" };
      return {
        ...view,
        writable: view.writable && view.revision > unconfirmed,
        value: project(view.value, true),
        user: project(view.user),
        base: project(view.base),
      };
    },
    async mutate(ops, revision) {
      const view = raw.getSnapshot();
      if (
        view.status !== "ready" ||
        view.revision !== revision ||
        revision <= unconfirmed ||
        !view.writable ||
        !inspect(view)
      )
        return false;
      const mapped = [];
      for (const {
        path: [id, ...rest],
        ...op
      } of ops) {
        const prefix = paths.get(id);
        if (!prefix || retired.has(prefix[1]) || !Object.hasOwn(view.value.profiles, prefix[1]))
          return false;
        mapped.push({ ...op, path: [...prefix, ...rest] });
      }
      batches.push(mapped.map((op) => op.path));
      try {
        const ack = await raw.mutate(mapped, revision);
        if (ack !== false) unconfirmed = revision;
        return ack;
      } catch (error) {
        unconfirmed = revision;
        throw error;
      }
    },
  };
}

export const makeGroups = (parents) =>
  parents.map((id) => ({
    id,
    label: "pilot." + id,
    restorable: true,
    repeat: { rows: id + "rules", order: id + "order" },
    items: [
      {
        id: id + "limit",
        label: "pilot." + id + "limit",
        type: "number",
        default: 10,
        restorable: true,
        binding: { key: id + "limit", path: ["limit"] },
      },
    ],
  }));
export const groups = makeGroups(["a", "b"]);
