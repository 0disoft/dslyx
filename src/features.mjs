export const layouts = Object.freeze(["settings", "list", "custom"]);
const addOnly = ["language", "check"];
export const features = Object.freeze([...layouts, ...addOnly]);
export const featureHelp = [...addOnly.toSorted(), ...layouts].join("|");
