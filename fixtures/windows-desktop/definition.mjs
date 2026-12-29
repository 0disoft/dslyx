// @ts-check
const currencies = /** @type {const} */ ([
  { value: "auto", label: "common.auto" },
  { value: "KRW", label: "currency.krw" },
  { value: "USD", label: "currency.usd" },
  { value: "EUR", label: "currency.eur" },
]);

/** @satisfies {readonly import("./vendor/contract.mjs").Category[]} */
export const categories = /** @type {const} */ ([{
  id: "general", label: "common.general",
  items: [
    {
      id: "currency", binding: { key: "currency", path: ["currency"] },
      type: "select", label: "currency.title", default: "auto", options: currencies,
    },
    {
      id: "legacy", binding: { key: "legacy", path: ["legacy"] },
      type: "select", label: "legacy.title", default: "RETIRED",
      options: [...currencies, { value: "RETIRED", label: "legacy.retired" }],
    },
  ],
}]);

export const messages = {
  en: {
    "currency.title": "Display currency", "legacy.title": "Previous currency",
    "currency.krw": "KRW", "currency.usd": "USD", "currency.eur": "EUR",
    "legacy.retired": "Retired",
  },
  ko: {
    "currency.title": "표시 통화", "legacy.title": "이전 통화",
    "currency.krw": "KRW", "currency.usd": "USD", "currency.eur": "EUR",
    "legacy.retired": "사용 종료",
  },
};
