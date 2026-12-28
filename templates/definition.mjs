// @ts-check
// Shared by the DSH host and the settings panel. IDs are persisted storage keys.
/** @satisfies {readonly import("./vendor/contract.mjs").Category[]} */
export const categories = /** @type {const} */ ([
  {
    id: "general",
    label: "common.general",
    items: [
      { id: "enabled", label: "common.enabled", type: "toggle", default: false },
      {
        id: "mode",
        label: "settings.mode",
        type: "select",
        default: "auto",
        options: [
          { value: "auto", label: "common.auto" },
          { value: "manual", label: "settings.manual" },
        ],
      },
    ],
  },
  {
    id: "advanced",
    label: "common.advanced",
    items: [
      {
        id: "limit",
        label: "settings.limit",
        type: "number",
        integer: true,
        min: 1,
        max: 100,
        default: 10,
      },
      { id: "note", label: "settings.note", type: "text", default: "", maxLength: 80 },
    ],
  },
]);

// Check each select default against its own options without widening the literal IDs.
/** @satisfies {import("./vendor/contract.mjs").ValidDefaults} */ (categories);

/** @satisfies {Record<string, Record<string, string>>} */
export const messages = {
  en: {
    "settings.mode": "Mode",
    "settings.manual": "Manual",
    "settings.limit": "Limit",
    "settings.note": "Note",
  },
  ko: {
    "settings.mode": "모드",
    "settings.manual": "수동",
    "settings.limit": "한도",
    "settings.note": "메모",
  },
};
