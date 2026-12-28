import { settings } from "./vendor/settings.mjs";

export function mount(ctx, React, id) {
  settings(ctx, React, id, {
    categories: [
      { id: "general", label: "common.general", items: [{ id: "enabled", label: "common.enabled" }] },
      { id: "advanced", label: "common.advanced", items: [{ id: "limit", label: "Limit" }] },
    ],
    // Demo controls only. Connect the plugin's own persistence here.
    renderItem: ({ item, controlId }) =>
      React.createElement("input", {
        id: controlId,
        type: item.id === "enabled" ? "checkbox" : "number",
      }),
  });
}
