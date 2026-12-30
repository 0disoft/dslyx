export const layouts = Object.freeze(["settings", "list", "custom"]);
const addOnly = ["language", "check"];
export const features = Object.freeze([...layouts, ...addOnly]);
export const featureHelp = [...addOnly.toSorted(), ...layouts].join("|");

export const featureEntry = (feature) => "dslyx/" + feature + ".mjs";
export const runtimePath = (feature) => "dslyx/vendor/" + feature + ".mjs";
export const schemaPath = "dslyx/vendor/schema.mjs";

export function vendorPaths(feature, persistent) {
  if (feature === "check") return {};
  return {
    runtime: runtimePath(feature),
    ...(persistent && {
      contract: "dslyx/vendor/contract.d.mts",
      schema: schemaPath,
    }),
    ...(feature === "language" && { language: "dslyx/vendor/language.d.mts" }),
  };
}
