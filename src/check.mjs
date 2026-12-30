import { parseProjectJson, readOptionalFile } from "./check-file.mjs";
import { join } from "node:path";
import { definePages } from "./pages.mjs";
import { extract } from "./extract.mjs";

const variables = (message) =>
  !message.includes("{")
    ? []
    : [...new Set(Array.from(message.matchAll(/\{(\w+)\}/g), (m) => m[1]))].sort();
const list = (value) =>
  Array.isArray(value) && value.every((s) => typeof s === "string" && s.length);

function config(root) {
  const text = readOptionalFile(join(root, "dslyx.json"));
  const data = text === undefined ? {} : parseProjectJson(text.replace(/^\uFEFF/, ""), "dslyx.json");
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error("Expected a dslyx.json object.");
  const { locales = [], fallback = {}, allowDynamic = [] } = data;
  if (
    !list(locales) ||
    !list(allowDynamic) ||
    !fallback ||
    typeof fallback !== "object" ||
    Array.isArray(fallback) ||
    !list(Object.keys(fallback)) ||
    !list(Object.values(fallback)) ||
    Object.keys(data).some((k) => !["locales", "fallback", "allowDynamic"].includes(k))
  ) {
    throw Error("Invalid dslyx.json. Expected locales, allowDynamic arrays and a fallback map.");
  }
  const links = new Map(Object.entries(fallback));
  for (const start of links.keys()) {
    const seen = new Set();
    for (let lang = start; lang; lang = links.get(lang)) {
      if (seen.has(lang)) throw Error("Fallback cycle at " + lang);
      seen.add(lang);
    }
  }
  return { locales, links, allowDynamic };
}

export function namespaceContext(records, calls) {
  const namespaces = new Set(records.filter((r) => !r.isFile).map((r) => r.ns));
  const boundNames = new Set(calls.map((call) => call.ns).filter(Boolean));
  const defaultNs =
    namespaces.size === 1
      ? [...namespaces][0]
      : !namespaces.size && boundNames.size === 1
        ? [...boundNames][0]
        : "default";
  return { namespaces, defaultNs };
}

export function check(root) {
  return runCheck(root, config(root));
}

export function checkWithScope(root, scan = extract) {
  const settings = config(root);
  const { locales, links, allowDynamic } = settings;
  return {
    evidence: runCheck(root, settings, scan),
    scope: {
      locales: [...new Set(locales)].sort(),
      fallback: [...links].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      allowDynamic: [...new Set(allowDynamic)].sort(),
    },
  };
}

function runCheck(root, { locales, links, allowDynamic }, scan = extract) {
  const manifest = readOptionalFile(join(root, "dslyx.pages.json"));
  const hasPages = manifest !== undefined;
  if (hasPages) {
    const pages = parseProjectJson(manifest, "dslyx.pages.json");
    try {
      definePages(pages);
    } catch (error) {
      throw Error("dslyx.pages.json: " + error.message);
    }
  }
  const { records, calls, unknown } = scan(root);
  const diagnostics = [];
  const groups = new Map();
  const { namespaces, defaultNs } = namespaceContext(records, calls);
  function report(at, severity, code, namespace, locale, key, fix) {
    const { file, line, column } = at;
    diagnostics.push({ file, line, column, severity, code, namespace, locale, key, fix });
  }
  function group(ns) {
    if (!groups.has(ns)) groups.set(ns, new Map());
    return groups.get(ns);
  }
  function add(ns, record, entries) {
    const languages = group(ns);
    if (!languages.has(record.lang))
      languages.set(record.lang, { at: record, keys: new Map(), incomplete: false });
    const dict = languages.get(record.lang);
    dict.incomplete ||= record.incomplete;
    for (const entry of entries) {
      if (dict.keys.has(entry.key))
        report(
          entry,
          "error",
          "duplicate",
          ns,
          record.lang,
          entry.key,
          "Keep one definition for " + entry.key,
        );
      dict.keys.set(entry.key, entry);
    }
  }
  const hasMetadata = records.some(
    (r) => r.hasMeta || (r.isFile && r.entries.some((e) => e.key.startsWith("meta."))),
  );
  const unresolved = new Set(unknown.map((item) => item.ns).filter(Boolean));
  const hasFileUI = records.some(
    (r) => r.isFile && (!r.hasMeta || r.hasUI || r.entries.some((e) => !e.key.startsWith("meta."))),
  );
  for (const record of records) {
    if (!record.isFile) {
      add(record.ns, record, record.entries);
      continue;
    }
    if (hasMetadata)
      add(
        "@metadata",
        record,
        record.entries.filter((e) => e.key.startsWith("meta.")),
      );
    const ui = record.entries
      .filter((e) => !e.key.startsWith("meta."))
      .map((e) => ({ ...e, key: e.key.replace(/^ui\./, "") }));
    // Empty UI dictionaries still declare a locale when code registers other languages.
    const declaresUI = record.hasUI || (!record.hasMeta && !record.entries.length);
    if (ui.length || declaresUI || (hasFileUI && !namespaces.size && !unresolved.size))
      add(defaultNs, record, ui);
  }
  for (const item of unknown)
    report(
      item,
      "warning",
      "unresolved-dictionary",
      item.ns ?? null,
      null,
      item.key,
      "Use a static dictionary or verify the runtime value.",
    );
  let allowed = 0;
  const references = new Map();
  for (const call of calls) {
    const ns = call.ns ?? defaultNs;
    if (call.key === undefined) {
      if (allowDynamic.includes(call.expression)) allowed++;
      else
        report(
          call,
          "warning",
          "dynamic-key",
          ns,
          null,
          call.expression,
          "Verify at runtime or allow this expression in dslyx.json: " +
            JSON.stringify(call.expression),
        );
      continue;
    }
    if (call.dynamicNamespace || (!call.ns && namespaces.size > 1)) {
      report(
        call,
        "warning",
        "ambiguous-namespace",
        null,
        null,
        call.key,
        "Use locale.bind(namespace).",
      );
      continue;
    }
    if (!references.has(ns)) references.set(ns, new Map());
    const keys = references.get(ns);
    if (!keys.has(call.key)) keys.set(call.key, []);
    keys.get(call.key).push(call);
    group(ns);
  }
  for (const [ns, dictionaries] of groups) {
    const meta = ns === "@metadata";
    const langs = new Set([...locales, ...dictionaries.keys(), ...links.keys(), ...links.values()]);
    const refs = references.get(ns) ?? new Map();
    const keys = new Set(refs.keys());
    for (const dict of dictionaries.values()) for (const key of dict.keys.keys()) keys.add(key);
    if (meta) {
      keys.add("meta.title");
      keys.add("meta.description");
    }
    const candidates = new Set([dictionaries.get("en"), ...dictionaries.values()]);
    for (const key of keys) {
      const sites = refs.get(key) ?? [];
      let baseline;
      for (const dictionary of candidates) {
        const entry = dictionary?.keys.get(key);
        if (entry?.message.trim()) {
          baseline = entry;
          break;
        }
      }
      const expected = baseline && variables(baseline.message);
      const signature = expected?.join();
      const signatures = links.size ? new Map() : undefined;
      if (!dictionaries.size) {
        for (const site of sites)
          report(
            site,
            "warning",
            "unresolved-dictionary",
            ns,
            null,
            key,
            "Provide a literal locale.register dictionary or locale/*.json.",
          );
      }
      for (const lang of dictionaries.size ? langs : []) {
        let entry,
          incomplete = unresolved.has(ns);
        for (let id = lang; id; id = links.get(id)) {
          const dict = dictionaries.get(id);
          entry = dict?.keys.get(key);
          if (entry) break;
          incomplete ||= dict?.incomplete;
        }
        if (!entry || !entry.message.trim()) {
          const at = dictionaries.get(lang)?.at ?? dictionaries.values().next().value?.at;
          for (const site of sites.length ? sites : [at]) {
            report(
              site,
              incomplete ? "warning" : "error",
              incomplete ? "unverified-key" : "missing-key",
              ns,
              lang,
              key,
              "Add " + JSON.stringify(key) + ": " + JSON.stringify(baseline?.message ?? "…"),
            );
          }
        } else if (entry !== baseline) {
          let actual = signatures?.get(entry);
          if (actual === undefined) {
            actual = variables(entry.message).join();
            signatures?.set(entry, actual);
          }
          if (actual === signature) continue;
          report(
            entry,
            "error",
            "placeholder-mismatch",
            ns,
            lang,
            key,
            "Match placeholders in " + JSON.stringify(baseline.message),
          );
        }
      }
      if (expected?.length)
        for (const site of sites) {
          if (!site.args) {
            report(
              site,
              "warning",
              "unverified-arguments",
              ns,
              null,
              key,
              "Verify " + expected.join(", ") + " at runtime.",
            );
          } else if (expected.some((v) => !site.args.includes(v))) {
            report(
              site,
              "error",
              "missing-argument",
              ns,
              null,
              key,
              "Supply { " + expected.map((v) => v + ": value").join(", ") + " }",
            );
          }
        }
    }
  }
  if (!hasPages && !records.length && !calls.length && !unknown.length) {
    report(
      { file: ".", line: 1, column: 1 },
      "warning",
      "no-input",
      null,
      null,
      null,
      "No recognized locale registrations, metadata or translation calls.",
    );
  }
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  return {
    errors,
    warnings: diagnostics.length - errors,
    calls: calls.length,
    allowed,
    diagnostics,
  };
}
