import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { diffLines } from "diff";

export function apply(dir, original, project, target) {
  const stats = { files: [], added: 0, deleted: 0, generated: 0 };
  for (const file of [...Object.keys(original), project.adapter, ...(project.key === "ci" ? ["src/client/select.d.ts"] : [])]) {
    const path = join(dir, file);
    const before = existsSync(path) ? readFileSync(path, "utf8") : undefined;
    const after = target[file];
    if (before === after) continue;
    stats.files.push(file);
    if (Object.hasOwn(original, file)) {
      for (const part of diffLines(before, after)) {
        if (part.added) stats.added += part.count;
        if (part.removed) stats.deleted += part.count;
      }
    } else stats.generated += Buffer.byteLength(after ?? "") - Buffer.byteLength(before ?? "");
    if (after === undefined) unlinkSync(path);
    else writeFileSync(path, after);
  }
  return stats;
}
