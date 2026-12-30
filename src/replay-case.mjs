import { lstatSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { readSchema } from "./schema-source.mjs";
import { readOptionalFile } from "./check-file.mjs";
import { digest, isDigest } from "./ownership.mjs";
import { safePath } from "./project-files.mjs";
import { validate } from "./fields.mjs";
import { validateCategories } from "./categories.mjs";
import { replayStates } from "./editor-state.mjs";
import { scenarios } from "../playground/state.mjs";

function check(ok, message) {
  if (!ok) throw Error(message);
}
function shape(obj, keys) {
  check(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) => keys.includes(k)),
    "Unexpected JSON property or record",
  );
}
function local(dir, file, extension) {
  if (typeof file === "string" && file.startsWith("./")) file = file.slice(2);
  check(
    typeof file === "string" &&
      /^[\w.-]+(?:\/[\w.-]+)*$/.test(file) &&
      !file.split("/").some((part) => part.startsWith(".") || part === "node_modules") &&
      extension.test(file),
    "Expected a local file below the case directory",
  );
  return safePath(dir, file);
}
function json(path) {
  const maxBytes = 1024 * 1024;
  const stat = lstatSync(path);
  check(stat.isFile() && stat.size <= maxBytes, "Expected a regular JSON file up to 1 MiB");
  const source = readOptionalFile(path, maxBytes);
  try {
    return JSON.parse(source);
  } catch {
    throw Error("Invalid JSON");
  }
}

export function definition(path) {
  check(lstatSync(path).isFile(), "Expected a regular definition file");
  const { categories, namespace, review, partial } = readSchema(path);
  check(!partial && !review.length, "Replay requires a fully static settings definition");
  const fingerprint = digest(JSON.stringify({ namespace, categories }));
  return {
    categories: validateCategories(categories),
    namespace: namespace ?? "settings",
    fingerprint,
  };
}

const fields = ["field", "row"];
const rules = {
  select: ["category"],
  input: [...fields, "input"],
  peer: [...fields, "input"],
  unset: fields,
  restore: fields,
  add: ["group", "before"],
  move: ["group", "row", "before"],
  remove: ["group", "row"],
  apply: ["result"],
  retry: ["result"],
  cancel: [],
  resolve: ["choices"],
  expect: [
    ...fields,
    "value",
    "explicit",
    "category",
    "group",
    "order",
    "review",
    "state",
    "revision",
    "changes",
    "operations",
    "requests",
  ],
};
const counts = ["revision", "changes", "operations", "requests"];

// Aliases follow add order across all groups and survive deletion for the whole replay.
const nextRowAlias = (count) => "r" + (count + 1);

export function createRowAliases() {
  const keys = new Map();
  const aliases = new Map();
  function registerRow(key) {
    const alias = nextRowAlias(aliases.size);
    aliases.set(key, alias);
    keys.set(alias, key);
    return alias;
  }
  return { keys, aliases, registerRow };
}

function validateSteps(steps, categories, inputs) {
  const groups = new Map(categories.map((c) => [c.id, c]));
  const byId = new Map(
    categories.flatMap((c) =>
      c.items.map((field) => [field.id, { field, group: c.repeat ? c.id : undefined }]),
    ),
  );
  const rows = new Map();
  const alias = (name, group) =>
    check(
      typeof name === "string" && rows.has(name) && rows.get(name) === group,
      "Unknown row alias for this group",
    );
  for (const [i, s] of steps.entries()) {
    try {
      check(typeof s?.action === "string" && Object.hasOwn(rules, s.action), "Unknown action");
      shape(s, ["action", ...rules[s.action]]);
      if (s.category !== undefined || s.action === "select")
        check(groups.has(s.category), "Unknown category");
      if (s.group !== undefined || ["add", "remove", "move"].includes(s.action))
        check(groups.get(s.group)?.repeat, "Unknown repeat group");
      if (s.action === "expect") {
        check(
          counts.some((k) => s[k] !== undefined) ||
            ["value", "explicit", "category", "order", "review", "state"].some(
              (k) => s[k] !== undefined,
            ),
          "Empty expectation",
        );
        for (const k of counts)
          if (s[k] !== undefined)
            check(Number.isSafeInteger(s[k]) && s[k] >= 0, "Invalid expected count");
        if (s.review !== undefined)
          check(
            Array.isArray(s.review) &&
              s.review.every((kind) =>
                [
                  "field",
                  "independent",
                  "inheritance",
                  "insert",
                  "missing",
                  "order",
                  "remove",
                ].includes(kind),
              ),
            "Invalid expected conflict review",
          );
        if (s.state !== undefined) check(replayStates.includes(s.state), "Invalid editor state");
        if (s.explicit !== undefined)
          check(typeof s.explicit === "boolean", "Expected explicit boolean");
        if (s.group !== undefined || s.order !== undefined) {
          check(
            s.group && Array.isArray(s.order) && new Set(s.order).size === s.order.length,
            "Invalid expected order",
          );
          for (const name of s.order) alias(name, s.group);
        }
        check(
          (s.field !== undefined) === (s.value !== undefined || s.explicit !== undefined),
          "Field expectation requires a target and value or ownership",
        );
      }
      if (["input", "peer", "unset", "restore"].includes(s.action) || s.field !== undefined) {
        const target = byId.get(s.field);
        check(target, "Unknown field");
        if (target.group) alias(s.row, target.group);
        else check(s.row === undefined, "Fixed fields do not use row aliases");
        if (["input", "peer"].includes(s.action) || s.value !== undefined) {
          const key = s.action === "expect" ? s.value : s.input;
          check(typeof key === "string" && Object.hasOwn(inputs, key), "Missing synthetic input");
          check(
            !validate(target.field, inputs[key]),
            "Synthetic input does not satisfy field constraints",
          );
        }
      } else if (s.row !== undefined || s.action === "move" || s.action === "remove") {
        check(s.action === "move" || s.action === "remove", "Unexpected row alias");
        alias(s.row, s.group);
      }
      if (s.before !== undefined) alias(s.before, s.group);
      if (s.action === "add") rows.set(nextRowAlias(rows.size), s.group);
      if (s.result !== undefined)
        check(["applied", "refused"].includes(s.result), "Invalid save result");
      if (s.action === "resolve")
        check(
          Array.isArray(s.choices) && s.choices.every((v) => v === "keep" || v === "discard"),
          "Invalid conflict choices",
        );
    } catch (error) {
      throw Error("Step " + (i + 1) + ": " + error.message);
    }
  }
  const last = steps.at(-1);
  check(
    last.action === "expect" && last.state !== undefined && last.operations !== undefined,
    "End with an expect step containing state and operations",
  );
}

export function loadCase(file) {
  const dir = dirname(resolve(file));
  const spec = json(file);
  shape(spec, [
    "format",
    "definition",
    "fingerprint",
    "surface",
    "scenario",
    "fixture",
    "steps",
    "timeoutMs",
  ]);
  check(spec.format === 1 && spec.surface === "settings", "Expected format 1 and surface settings");
  check(
    typeof spec.scenario === "string" && Object.hasOwn(scenarios, spec.scenario),
    "Unknown scenario",
  );
  check(
    Array.isArray(spec.steps) && spec.steps.length > 0 && spec.steps.length <= 500,
    "Expected 1 to 500 steps",
  );
  const timeout = spec.timeoutMs === undefined ? 10000 : spec.timeoutMs;
  check(Number.isSafeInteger(timeout) && timeout >= 1 && timeout <= 60000, "Invalid timeoutMs");
  const schema = definition(local(dir, spec.definition, /\.[cm]?[jt]sx?$/));
  check(
    isDigest(spec.fingerprint) && spec.fingerprint === schema.fingerprint,
    "Definition fingerprint mismatch",
  );
  const inputs = json(local(dir, spec.fixture, /\.json$/));
  check(
    inputs && typeof inputs === "object" && !Array.isArray(inputs),
    "Expected a synthetic fixture object",
  );
  for (const [name, value] of Object.entries(inputs)) {
    check(
      /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name) &&
        (typeof value === "boolean" ||
          Number.isFinite(value) ||
          (typeof value === "string" && !/(?:[a-z][\w+.-]*:|\/\/)/i.test(value))),
      "Expected named synthetic scalars without URLs",
    );
  }
  validateSteps(spec.steps, schema.categories, inputs);
  return { ...schema, scenario: spec.scenario, steps: spec.steps, inputs, timeout };
}
