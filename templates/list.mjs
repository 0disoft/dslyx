import { list } from "./vendor/list.mjs";

export function mount(ctx, React, id) {
  list(ctx, React, id, [
    { id: "a", title: "Sample A", detail: "Synthetic request · 200" },
    { id: "b", title: "Sample B", detail: "Synthetic request · 404" },
  ]);
}
