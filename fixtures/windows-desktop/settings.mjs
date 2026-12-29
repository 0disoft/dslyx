import { persistent } from "./vendor/settings.mjs";
import { categories, messages } from "./definition.mjs";

// The host still accepts the old value. The current client no longer offers it.
// Field must display the inherited value as a disabled option without writing it.
const client = categories.map((category) => ({
  ...category,
  items: category.items.map((item) =>
    item.id === "legacy"
      ? { ...item, default: "auto", options: item.options.filter((o) => o.value !== "RETIRED") }
      : item,
  ),
}));

export function mount(ctx, React, id) {
  persistent(ctx, React, id, client, messages);
}
