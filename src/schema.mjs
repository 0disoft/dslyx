import { put } from "./bindings.mjs";
import { validateCategories } from "./starter.mjs";
import { validate } from "./fields.mjs";

function hostField(z, field) {
  switch (field.type) {
    case "toggle":
      return z.boolean();
    case "number": {
      let schema = z.number();
      // Schemastery anchors step to min, so an integer range must start on an integer.
      if (field.min !== undefined)
        schema = schema.min(field.integer ? Math.ceil(field.min) : field.min);
      if (field.max !== undefined)
        schema = schema.max(field.integer ? Math.floor(field.max) : field.max);
      return field.integer ? schema.step(1) : schema;
    }
    case "text": {
      let schema = z.string();
      if (field.maxLength !== undefined) schema = schema.max(field.maxLength);
      return field.required ? schema.pattern(/\S/) : schema;
    }
    case "select":
      return z.union(field.options.map((option) => option.value));
    default:
      throw Error("Unsupported shared field type for " + field.id);
  }
}

export function createConfig(z, categories, hostOnly = {}) {
  validateCategories(categories);
  const fields = {};
  const leaves = new Set();
  function object(node) {
    return z.object(
      Object.fromEntries(
        Object.entries(node).map(([key, child]) => [
          key,
          leaves.has(child) ? child : object(child),
        ]),
      ),
    );
  }
  for (const [key, schema] of Object.entries(hostOnly)) {
    leaves.add(schema);
    Object.defineProperty(fields, key, { enumerable: true, value: schema });
  }
  for (const { items, repeat } of categories) {
    const columns = {};
    if (repeat && [repeat.rows, repeat.order].some((key) => Object.hasOwn(hostOnly, key)))
      throw Error("Host-only field collision: " + repeat.rows);
    for (const field of items) {
      if (!repeat && Object.hasOwn(hostOnly, field.binding.path[0]))
        throw Error("Host-only field collision: " + field.id);
      if (
        field.integer !== undefined &&
        (field.type !== "number" || typeof field.integer !== "boolean")
      )
        throw Error("Invalid integer flag for " + field.id);
      if (
        field.required !== undefined &&
        (field.type !== "text" || typeof field.required !== "boolean")
      )
        throw Error("Invalid required flag for " + field.id);
      if (field.validate !== undefined)
        throw Error("Custom validators cannot be shared with the host: " + field.id);
      const schema = hostField(z, field);
      const issue = validate(field, field.default);
      if (issue) throw Error("Invalid default for " + field.id + ": " + issue);
      if (repeat) {
        columns[field.binding.path[0]] = schema.default(field.default);
        continue;
      }
      const leaf = schema.default(field.default).volatile();
      leaves.add(leaf);
      put(fields, field.binding.path, leaf);
    }
    if (repeat) {
      fields[repeat.rows] = z.dict(z.object(columns)).default({}).volatile();
      fields[repeat.order] = z.array(z.string()).default([]).volatile();
      leaves.add(fields[repeat.rows]);
      leaves.add(fields[repeat.order]);
    }
  }
  return object(fields);
}
