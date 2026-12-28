import { persistent } from "./vendor/settings.mjs";

export function mount(ctx, React, id) {
  // Keep field IDs and constraints in sync with Config in index.js.
  persistent(ctx, React, id, [
    {
      id: "general",
      label: "common.general",
      items: [{ id: "enabled", label: "common.enabled", type: "toggle" }],
    },
    {
      id: "advanced",
      label: "common.advanced",
      items: [{ id: "limit", label: "Limit", type: "number", integer: true, min: 1, max: 100 }],
    },
  ]);
}
