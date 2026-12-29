import { digest } from "./ownership.mjs";
import { dirname, join } from "node:path";
import {
  linkSync,
  renameSync,
  closeSync,
  fstatSync,
  openSync,
  rmdirSync,
  unlinkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

export const stat = (file) => lstatSync(file, { throwIfNoEntry: false });

// Never follow links below the project boundary, including dangling links.
export function safePath(dir, file) {
  let path = dir;
  for (const part of file.split("/").slice(0, -1)) {
    path = join(path, part);
    const meta = stat(path);
    if (meta && !meta.isDirectory()) throw Error("Unsafe directory: " + path);
  }
  return join(dir, file);
}

export function writeChanges(dir, changes, files) {
  const undo = [];
  function ensureDirectory(path) {
    const existing = stat(path);
    if (existing) {
      if (!existing.isDirectory()) throw Error("Unsafe directory: " + path);
      return;
    }
    if (dirname(path) !== path) ensureDirectory(dirname(path));
    mkdirSync(path);
    undo.push(() => rmdirSync(path));
  }
  try {
    for (const { file, status, backup, expected } of changes) {
      if (status !== "create" && status !== "replace" && status !== "remove") continue;
      const path = safePath(dir, file);
      let mode;
      if (status === "replace" || status === "remove") {
        const prior = safePath(dir, backup);
        ensureDirectory(dirname(prior));
        const current = stat(path);
        if (!current?.isFile() || stat(prior) || digest(readFileSync(path)) !== expected)
          throw Error("File changed before update: " + file);
        mode = current.mode & 0o777;
        renameSync(path, prior);
        undo.push(() => {
          safePath(dir, file);
          if (stat(path)) throw Error("Preserved changed file: " + path + "; original: " + prior);
          linkSync(prior, path);
          unlinkSync(prior);
        });
        if (!stat(prior)?.isFile() || digest(readFileSync(prior)) !== expected)
          throw Error("File changed during update: " + file);
        if (status === "remove") continue;
      }
      ensureDirectory(dirname(path));
      const fd = openSync(path, "wx", mode);
      try {
        writeFileSync(fd, files[file]);
      } finally {
        // Record even partially written files, but never unlink later replacements or edits.
        try {
          const written = fstatSync(fd, { bigint: true });
          undo.push(() => {
            safePath(dir, file);
            const current = lstatSync(path, { bigint: true, throwIfNoEntry: false });
            if (!current) return;
            if (
              current.dev !== written.dev ||
              current.ino !== written.ino ||
              current.ctimeNs !== written.ctimeNs ||
              current.size !== written.size
            )
              throw Error("Preserved changed file: " + path);
            unlinkSync(path);
          });
        } finally {
          closeSync(fd);
        }
      }
    }
  } catch (error) {
    const failures = [];
    for (const rollback of undo.reverse()) {
      try {
        rollback();
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length)
      throw new AggregateError(
        [error, ...failures],
        error.message + " | Rollback incomplete: " + failures.map((e) => e.message).join("; "),
        { cause: error },
      );
    throw error;
  }
}
