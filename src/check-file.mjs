import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";

export function readOptionalFile(file) {
  const entry = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!entry || entry.isSymbolicLink()) return undefined;
  if (!entry.isFile()) throw Error("Expected a regular file: " + file);
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const fd = openSync(file, flags);
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino)
      throw Error("File changed during check: " + file);
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}
