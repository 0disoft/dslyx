import { persistent, validateCategories } from "./vendor/settings.mjs";

// Keep field IDs and constraints in sync with Config in index.js.
const categories = validateCategories([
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

export function mount(ctx, React, id) {
  persistent(ctx, React, id, categories);
}
