// Generate a single TS declaration. Never infer missing-value semantics from a library name.
export function planInteger(input, storage) {
  const review = (reason) => ({ status: "review", reason });
  if (storage !== "zod-optional" && storage !== "schemastery-volatile")
    return review("Choose the existing missing-value policy explicitly.");
  const keys = ["id", "type", "integer", "min", "max", "default"];
  if (
    !input ||
    typeof input !== "object" ||
    Object.getPrototypeOf(input) !== Object.prototype ||
    Reflect.ownKeys(input).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(Object.getOwnPropertyDescriptor(input, key) ?? {}, "value"))
  )
    return review(
      "Use a plain integer declaration. Review custom constraints and transforms manually.",
    );
  const { id, type, integer, min, max, default: initial } = input;
  if (
    typeof id !== "string" ||
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id) ||
    ["__proto__", "constructor", "prototype"].includes(id)
  )
    return review("Expected a single safe field key.");
  if (
    type !== "number" ||
    integer !== true ||
    ![min, max, initial].every((n) => Number.isSafeInteger(n) && !Object.is(n, -0)) ||
    min > max ||
    initial < min ||
    initial > max
  )
    return review("Use inclusive safe integer limits and an in-range integer default.");
  if (storage === "schemastery-volatile" && (min < 0 || !Number.isSafeInteger(max - min)))
    return review("Schemastery measures step from the minimum. Review this range manually.");
  const key = JSON.stringify(id);
  if (storage === "schemastery-volatile")
    return {
      status: "ready",
      storage,
      source: `export const enum Setting { key = ${key} }
export const enum Limits {
  min = ${min},
  max = ${max},
  initial = ${initial},
}
`,
      schema:
        "Schema.number().min(Limits.min).max(Limits.max).step(1).default(Limits.initial).volatile()",
    };
  return {
    status: "ready",
    storage,
    source: `export const field = {
  id: ${key}, label: ${key}, type: "number", integer: true,
  min: ${min}, max: ${max}, default: ${initial}
} as const;
`,
    schema: "z.int().min(field.min).max(field.max).optional()",
  };
}
