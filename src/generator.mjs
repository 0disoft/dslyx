import { resolve } from "node:path";
import { generate } from "./generate.mjs";

export function createGenerator(directory) {
  const dir = resolve(directory);
  const session = { views: new Map(), files: new Set(), dirs: new Set() };
  return {
    run({ write = false } = {}) {
      if (typeof write !== "boolean") throw Error("Expected a boolean write option.");
      return generate(dir, { write }, session);
    },
    watch() {
      return { watchFiles: [...session.files], watchDirs: [...session.dirs] };
    },
  };
}
