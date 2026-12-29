import { bindings } from "./bindings.mjs";
import { definePages } from "./pages.mjs";
import { validateGroups } from "./rows.mjs";

export function validateFieldFlags(field) {
  if (field.integer !== undefined && (field.type !== "number" || typeof field.integer !== "boolean"))
    throw Error("Invalid integer flag for " + field.id);
  if (field.required !== undefined && (field.type !== "text" || typeof field.required !== "boolean"))
    throw Error("Invalid required flag for " + field.id);
}

export function validateCategoryBindings(categories) {
  const fixed = categories.filter((c) => !c.repeat).flatMap((c) => c.items);
  const { resolve } = bindings(fixed);
  validateGroups(
    fixed,
    categories.filter((c) => c.repeat),
  );
  return resolve;
}

export function validateCategories(categories) {
  const resolve = validateCategoryBindings(categories);
  function link(entry, lookup = resolve) {
    if (entry.when === undefined) return entry;
    let toggle;
    try {
      toggle = lookup(entry.when);
    } catch (error) {
      throw Error("Expected a toggle ID for " + entry.id + ".when", { cause: error });
    }
    if (toggle.type !== "toggle") throw Error("Expected a toggle ID for " + entry.id + ".when");
    return { ...entry, when: toggle.id };
  }
  const linked = categories.map((c) => {
    const lookup = c.repeat ? bindings(c.items).resolve : resolve;
    return { ...link(c), items: c.items.map((item) => link(item, lookup)) };
  });
  definePages([{ id: "settings", label: "Settings", categories: linked }]);
  return linked;
}
