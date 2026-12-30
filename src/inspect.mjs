import { extract } from "./extract.mjs";
import { namespaceContext } from "./check.mjs";
import { wiring } from "./doctor.mjs";

const position = ({ file, line, column }) => ({ file, line, column });

export function inspectProject(root, analysis = extract(root)) {
  const { records, calls, unknown, graph, sources } = analysis;
  const { entry, files, info } = wiring(root, graph);
  // A barrel can contain a broken chain even if its export has no call site yet.
  for (const source of sources.values()) {
    if (source.fileName.endsWith(".json")) continue;
    for (const [key, ref] of graph.index(source).exports) if (ref.site) graph.exported(source, key);
  }
  const unresolved = [...graph.issues.values()];
  if (!entry)
    unresolved.push({
      file: ".",
      line: 1,
      column: 1,
      reason: files.length ? "ambiguous-entry" : "missing-entry",
    });
  else if (!info?.ctx || info.uncertain)
    unresolved.push({ file: entry, line: 1, column: 1, reason: "unverified-wiring" });
  for (const item of unknown)
    unresolved.push({ ...position(item), reason: "unresolved-dictionary" });
  const { namespaces, defaultNs } = namespaceContext(records, calls);
  const index = new Map();
  for (const r of records) {
    const ns = r.ns ?? defaultNs;
    if (!index.has(ns)) index.set(ns, new Map());
    const entries = index.get(ns);
    for (const item of r.entries) {
      if (r.isFile && item.key.startsWith("meta.")) continue;
      const key = r.isFile ? item.key.replace(/^ui\./, "") : item.key;
      if (!entries.has(key)) entries.set(key, []);
      entries
        .get(key)
        .push({ locale: r.lang, ...position(item), registration: r.registration, via: r.via });
    }
  }
  const translations = calls.map((call) => {
    const namespace =
      call.dynamicNamespace || (!call.ns && namespaces.size > 1) ? null : (call.ns ?? defaultNs);
    const definitions = index.get(namespace)?.get(call.key) ?? [];
    const reason =
      call.key === undefined
        ? "dynamic-key"
        : !namespace
          ? "ambiguous-namespace"
          : !definitions.length
            ? "unresolved-key"
            : null;
    if (reason) unresolved.push({ ...position(call), reason });
    return {
      ...position(call),
      key: call.key ?? null,
      namespace,
      binding: call.binding,
      via: call.via,
      definitions,
    };
  });
  return {
    entry,
    candidates: files,
    files: [...sources.keys()],
    imports: graph.edges,
    registrations: info?.registrations ?? [],
    translations,
    unresolved,
  };
}
