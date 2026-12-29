import { scenarioForm } from "../../playground/scenario.mjs";
import { editorState } from "../../playground/diagnostics.mjs";
import { groups, profileForm } from "./profile-form.mjs";

// The same local alias in two profiles must never share a lookup table.
export async function session() {
  const raw = scenarioForm("normal", { profiles: {} });
  const profiles = Object.fromEntries(
    groups.map(({ id }) => [
      id,
      {
        generation: crypto.randomUUID(),
        rules: {},
        order: [],
      },
    ]),
  );
  await raw.mutate([{ op: "set", path: ["profiles"], value: profiles }], 1);
  const sent = [];
  let refuse = true;
  const form = profileForm({
    ...raw,
    mutate(ops, revision) {
      sent.push({ revision, operations: structuredClone(ops) });
      if (refuse) {
        refuse = false;
        return false;
      }
      return raw.mutate(ops, revision);
    },
  });
  const keys = new Map(groups.map(({ id }) => [id, []]));
  function alias(parent, key) {
    const index = keys.get(parent).indexOf(key);
    if (index < 0) throw Error("unbound row");
    return index + 1;
  }
  function bind(parent, key) {
    if (!key || keys.get(parent).includes(key)) throw Error("invalid row");
    keys.get(parent).push(key);
  }
  function capture(editor, selected) {
    const state = editor.getSnapshot();
    const stored = raw.getSnapshot().user.profiles;
    const data = groups.map(({ id, items }) => {
      const saved = stored[id];
      const draft = editor.rows(id).map(({ key }) => {
        const target = editor.target(items[0].id, key);
        return [
          alias(id, key),
          editor.read(target),
          state.overrides.includes(editor.locate(target)),
        ];
      });
      const persisted = saved?.order.map((key) => [
        alias(id, key),
        saved.rules[key].limit ?? 10,
        Object.hasOwn(saved.rules[key], "limit"),
      ]);
      if (saved && Object.keys(saved.rules).length !== persisted.length) throw Error("membership");
      return { draft, persisted: persisted ?? null };
    });
    const review = (state.review ?? []).map((item) => {
      const parent = groups.find(
        (g) => g.items[0].binding.key === editor.fields.get(item.id).binding.key,
      ).id;
      return [parent, alias(parent, item.row), item.kind, item.canKeep, item.required];
    });
    return {
      selected,
      state: editorState(state),
      revision: state.currentRevision,
      changes: state.changes.length,
      requests: sent.length,
      operations: sent.reduce((count, request) => count + request.operations.length, 0),
      writes: sent.map(({ revision, operations }) => [
        revision,
        operations.map(({ op, path, value }) => {
          const [root, parent, collection, row, leaf] = path;
          if (root !== "profiles" || path.length > 5) throw Error("invalid scope");
          const normalized =
            collection === "order" && op === "set" ? value.map((key) => alias(parent, key)) : value;
          return [
            op,
            parent,
            collection,
            row === undefined ? null : alias(parent, row),
            leaf ?? null,
            normalized ?? null,
          ];
        }),
      ]),
      review,
      data,
    };
  }
  return {
    form,
    bind,
    alias,
    capture,
    key: (id, n) => keys.get(id)[n - 1],
    remove: async (id) => {
      if (
        !(await raw.mutate([{ op: "unset", path: ["profiles", id] }], raw.getSnapshot().revision))
      )
        throw Error("peer refused");
    },
  };
}
