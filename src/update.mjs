import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { featureFiles, safePath, writeChanges } from "./scaffold.mjs";
import { version, digest, owner, recordPath } from "./ownership.mjs";

const features = ["settings", "list", "custom", "language", "check"];
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
const json = (data) => JSON.stringify(data, null, 2) + "\n";
const hash = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);

function load(dir, file) {
  const path = safePath(dir, file);
  const meta = stat(path);
  if (!meta) return;
  if (!meta.isFile()) throw Error("Expected regular file: " + file);
  return readFileSync(path);
}

function validate(data, feature) {
  if (
    !data ||
    data.format !== 1 ||
    data.feature !== feature ||
    typeof data.generatedBy !== "string" ||
    typeof data.persistent !== "boolean" ||
    (data.persistent && feature !== "settings") ||
    !data.files ||
    Array.isArray(data.files) ||
    typeof data.files !== "object"
  )
    throw Error("Invalid generation record: " + feature);
  for (const [file, entry] of Object.entries(data.files)) {
    if (
      entry?.owner !== owner(file) ||
      !hash(entry.original) ||
      !hash(entry.sha256) ||
      typeof entry.version !== "string"
    )
      throw Error("Invalid generation record for " + file);
  }
}

async function planUpdate(dir, changes, replacements) {
  let blocked = false;
  for (const feature of features) {
    const path = recordPath(feature);
    const bytes = load(dir, path);
    const data = bytes && JSON.parse(bytes.toString());
    if (bytes) validate(data, feature);
    if (
      data?.persistent &&
      [
        data.generatedBy,
        ...Object.values(data.files)
          .filter((entry) => entry.owner === "vendor")
          .map((entry) => entry.version),
      ].some((v) => v.split(".")[0] !== version.split(".")[0])
    )
      throw Error(
        "Incompatible settings generation in " +
          path +
          ". Keep the original CLI and migrate a copy using docs/migration-1.ko.md.",
      );
    const primary = feature === "check" ? "dslyx.json" : "dslyx/vendor/" + feature + ".mjs";
    if (
      !bytes &&
      !stat(safePath(dir, primary)) &&
      !stat(safePath(dir, "dslyx/" + feature + ".mjs"))
    )
      continue;
    const persistent =
      data?.persistent ??
      (feature === "settings" && !!stat(safePath(dir, "dslyx/vendor/schema.mjs")));
    const outputs = await featureFiles(feature, persistent);
    if (
      data &&
      feature === "settings" &&
      persistent !== Object.hasOwn(data.files, "dslyx/vendor/schema.mjs")
    )
      throw Error("Inconsistent settings generation record");
    let changed = false;
    let incomplete = false;
    for (const [file, content] of Object.entries(outputs)) {
      // Paths and ownership come from this generator, never from a project record.
      const meta = stat(safePath(dir, file));
      const current = meta?.isFile() ? digest(load(dir, file)) : null;
      const target = digest(content);
      const entry = data?.files[file];
      const status = !meta
        ? "missing"
        : !meta.isFile()
          ? "unsafe"
          : !entry
            ? "untracked"
            : entry.owner === "user"
              ? "user"
              : current !== entry.sha256
                ? "modified"
                : current === target
                  ? "unchanged"
                  : "update";
      changes.push({ feature, file, status, current, target, from: entry?.version });
      if (persistent && owner(file) === "vendor" && !["update", "unchanged"].includes(status))
        incomplete = true;
      if (status === "update") {
        replacements.push({ file, expected: current, content });
        entry.sha256 = target;
        entry.version = version;
        changed = true;
      }
    }
    if (changed && incomplete) blocked = true;
    if (changed) {
      const content = json(data);
      changes.push({
        feature,
        file: path,
        status: "record",
        current: digest(bytes),
        target: digest(content),
      });
      replacements.push({ file: path, expected: digest(bytes), content });
    }
  }
  return blocked;
}

async function planRestore(dir, id, changes, replacements) {
  if (!hash(id)) throw Error("Expected a backup ID");
  const base = ".dslyx/backups/" + id + "/";
  const plan = load(dir, base + "plan.json");
  if (!plan) throw Error("Backup not found: " + id);
  if (digest(plan) !== id) throw Error("Damaged backup plan: " + id);
  const { rows } = JSON.parse(plan.toString());
  const allowed = new Set(features.map(recordPath));
  for (const feature of features) {
    for (const file of Object.keys(await featureFiles(feature, feature === "settings")))
      if (owner(file) === "vendor") allowed.add(file);
  }
  if (!Array.isArray(rows) || !rows.length) throw Error("Invalid backup");
  for (const { file, before, after } of rows) {
    if (!allowed.delete(file) || !hash(before) || !hash(after)) throw Error("Invalid backup entry");
    const content = load(dir, base + file);
    if (!content || digest(content) !== before) throw Error("Damaged backup: " + file);
    const bytes = load(dir, file);
    const current = bytes ? digest(bytes) : null;
    const status = current === before ? "unchanged" : current === after ? "restore" : "conflict";
    changes.push({ file, status, current, target: before });
    if (status === "restore") replacements.push({ file, expected: after, content });
  }
}

export async function update(directory, { write = false, restore = "" } = {}) {
  const dir = resolve(directory);
  if (!stat(dir)?.isDirectory() || !stat(safePath(dir, "package.json"))?.isFile())
    throw Error("Expected a project with package.json");
  const changes = [],
    replacements = [];
  let blocked;
  if (restore) {
    await planRestore(dir, restore, changes, replacements);
    blocked = changes.some((c) => c.status === "conflict");
  } else blocked = await planUpdate(dir, changes, replacements);
  const result = { dir, version, changes, blocked, written: 0, backup: null };
  if (!write || blocked || !replacements.length) return result;
  const description = json({
    nonce: randomUUID(),
    rows: replacements.map((r) => ({ file: r.file, before: r.expected, after: digest(r.content) })),
  });
  const id = digest(description);
  const base = ".dslyx/backups/" + id + "/";
  const plan = base + "plan.json";
  const files = Object.fromEntries(replacements.map((r) => [r.file, r.content]));
  files[plan] = description;
  writeChanges(
    dir,
    [
      { file: plan, status: "create" },
      ...replacements.map(({ file, expected }) => ({
        file,
        status: "replace",
        expected,
        backup: base + file,
      })),
    ],
    files,
  );
  result.backup = id;
  result.written = replacements.length;
  return result;
}
