export const layouts = Object.freeze(["settings", "list", "custom"]);
const addOnly = ["language", "check"];
export const features = Object.freeze([...layouts, ...addOnly]);
export const featureHelp = [...addOnly.toSorted(), ...layouts].join("|");

export function vendorPaths(feature, persistent) {
  if (feature === "check") return {};
  return {
    runtime: "dslyx/vendor/" + feature + ".mjs",
    ...(persistent && {
      contract: "dslyx/vendor/contract.d.mts",
      schema: "dslyx/vendor/schema.mjs",
    }),
    ...(feature === "language" && { language: "dslyx/vendor/language.d.mts" }),
  };
}
