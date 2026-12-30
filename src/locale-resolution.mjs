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

export function ambiguousNamespace(call, namespaces) {
  return call.dynamicNamespace || (!call.ns && namespaces.size > 1);
}

export const isMetadata = (entry) => entry.key.startsWith("meta.");

export function uiKey(record, entry) {
  if (!record.isFile) return entry.key;
  if (!isMetadata(entry)) return entry.key.replace(/^ui\./, "");
}
