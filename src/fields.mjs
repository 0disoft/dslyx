export function defineFields(fields) {
  const schema = new Map();
  for (const field of fields) {
    if (typeof field?.id !== "string" || !field.id.trim() || schema.has(field.id))
      throw Error("Missing or duplicate field id: " + field?.id);
    if (!["text", "select", "number", "toggle", "custom"].includes(field.type))
      throw Error("Unknown field type for " + field.id);
    if (
      field.type === "number" &&
      ([field.min, field.max].some((n) => n !== undefined && !Number.isFinite(n)) ||
        field.min > field.max)
    )
      throw Error("Invalid numeric limits for " + field.id);
    if (
      field.type === "text" &&
      field.maxLength !== undefined &&
      (!Number.isSafeInteger(field.maxLength) || field.maxLength < 0)
    )
      throw Error("Invalid maxLength for " + field.id);
    if (field.type === "select") {
      if (
        !Array.isArray(field.options) ||
        !field.options.length ||
        field.options.some(
          (o) => typeof o?.value !== "string" || typeof o.label !== "string" || !o.label.trim(),
        ) ||
        new Set(field.options.map((o) => o.value)).size !== field.options.length
      )
        throw Error("Expected unique string choices for " + field.id);
    }
    schema.set(field.id, field);
  }
  return schema;
}
