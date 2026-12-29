export const namespace = "dsh-replay-demo";
export const categories = [
  {
    id: "general",
    label: "General",
    items: [
      {
        id: "limit",
        label: "Limit",
        binding: { key: "limit", path: ["limits", "count"] },
        type: "number",
        min: 1,
        max: 100,
        default: 10,
        restorable: true,
      },
      {
        id: "enabled",
        label: "Enabled",
        binding: { key: "enabled", path: ["enabled"] },
        type: "toggle",
        default: false,
        restorable: true,
      },
    ],
  },
  {
    id: "rules",
    label: "Rules",
    repeat: { rows: "byId", order: "order" },
    items: [
      {
        id: "score",
        label: "Score",
        binding: { key: "score", path: ["score"] },
        type: "number",
        default: 1,
      },
    ],
  },
];
