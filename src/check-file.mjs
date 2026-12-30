import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync } from "node:fs";

export function readOptionalFile(file, maxBytes = Infinity) {
  const entry = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!entry || entry.isSymbolicLink()) return undefined;
  if (!entry.isFile()) throw Error("Expected a regular file: " + file);
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const fd = openSync(file, flags);
  let failure;
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino)
      throw Error("File changed during check: " + file);
    if (maxBytes === Infinity) return readFileSync(fd, "utf8");
    // Read one extra byte to distinguish an exact fit from a growing file.
    const chunks = [];
    let total = 0;
    while (total <= maxBytes) {
      const chunk = Buffer.allocUnsafe(Math.min(65536, maxBytes + 1 - total));
      const count = readSync(fd, chunk, 0, chunk.length, null);
      if (!count) return Buffer.concat(chunks, total).toString("utf8");
      chunks.push(chunk.subarray(0, count));
      total += count;
    }
    throw Error("File exceeds " + maxBytes + " bytes: " + file);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      closeSync(fd);
    } catch (closeError) {
      if (!failure) throw closeError;
      throw new AggregateError(
        [failure, closeError],
        failure.message + " | Close failed for " + file + ": " + closeError.message,
        { cause: failure },
      );
    }
  }
}

export function parseProjectJson(text, file) {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // V8 may quote private input. Retain only numeric coordinates when available.
    const location = /\(line (\d+) column (\d+)\)$/.exec(error.message);
    const at = location ? ":" + location[1] + ":" + location[2] : "";
    throw new SyntaxError(file + at + ": Invalid JSON.");
  }
}
