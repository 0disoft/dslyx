import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { parseProjectJson } from "../src/check-file.mjs";

const labels = {
  settings: "설정",
  list: "목록",
  custom: "사용자 화면",
  kit: "dsh-kit 메인",
  sidebar: "사이드바 · 메인",
  composer: "입력창 우측",
};
const paths = {
  settings: "dslyx/settings.mjs",
  list: "dslyx/list.mjs",
  custom: "dslyx/custom.mjs",
  kit: "src/client/index.tsx",
  generated: "dslyx/surfaces.mjs",
  definition: "dslyx/definition.mjs",
};
// The shell only receives static data. Project code belongs inside the sandbox.
function generated(file) {
  const ast = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const decl = ast.statements
    .filter(ts.isVariableStatement)
    .flatMap((s) => s.declarationList.declarations)
    .find((d) => d.name.getText() === "surfaces");
  const items = parseProjectJson(decl?.initializer?.getText() ?? "null", paths.generated);
  if (!Array.isArray(items)) throw Error("Missing surface list. Run dslyx generate --write.");
  return items
    .filter((r) => r.kind !== "main")
    .map(({ id, kind, label }) => {
      if (
        !["sidebar", "settings", "composer"].includes(kind) ||
        typeof id !== "string" ||
        !/^([a-z0-9][a-z0-9._-]*)$/.test(id) ||
        typeof label !== "string"
      )
        throw Error("Invalid surface list. Run dslyx generate --write.");
      return {
        key: kind + ":" + id,
        id,
        kind,
        source: "generated",
        title: label,
        label: labels[kind] + " · " + label + (label === id ? "" : " (" + id + ")"),
      };
    });
}
export function catalog(project) {
  const files = Object.fromEntries(Object.entries(paths).map(([k, p]) => [k, resolve(project, p)]));
  const has = (k) => statSync(files[k], { throwIfNoEntry: false })?.isFile();
  const meta = parseProjectJson(readFileSync(resolve(project, "package.json"), "utf8"), "package.json");
  const persistent = has("settings") && has("definition");
  const rows = [];
  for (const kind of ["settings", "kit", "list", "custom"]) {
    if (has(kind))
      rows.push({
        key: kind,
        kind,
        label: labels[kind],
        source: kind === "settings" && persistent ? "persistent" : kind,
      });
  }
  const multi = meta.dslyx?.surfaces === true && has("generated");
  if (multi) rows.push(...generated(files.generated));
  if (!meta.name || typeof meta.name !== "string" || (!rows.length && !multi))
    throw Error(
      "Expected a named project with dslyx/settings.mjs, list.mjs, custom.mjs, generated surfaces or a dsh-kit src/client/index.tsx entry. Use a JSX file for other projects.",
    );
  return { rows, files, name: meta.name };
}

export function refreshSurfaces(generator) {
  const result = generator.run({ write: true });
  if (result.blocked)
    throw Error(
      "Edited or unowned surface outputs: " +
        result.changes
          .filter((c) => c.status === "conflict")
          .map((c) => c.file)
          .join(", "),
    );
}

export function catalogPlugin(project, here, generator = undefined) {
  return {
    name: "surface-catalog",
    setup(build) {
      let snapshot;
      build.onStart(() => {
        snapshot = undefined;
      });
      function load() {
        try {
          if (generator) refreshSurfaces(generator);
          return project ? catalog(project) : { rows: [], files: {} };
        } catch (error) {
          return { errors: [{ text: error.message }] };
        }
      }
      build.onResolve({ filter: /^dslyx-preview-(catalog|loaders)$/ }, ({ path }) => ({
        path,
        namespace: "preview-data",
      }));
      build.onLoad({ filter: /.*/, namespace: "preview-data" }, ({ path }) => {
        snapshot ??= load();
        const watch = generator?.watch();
        if (snapshot.errors) return { ...snapshot, ...watch };
        const { rows, files } = snapshot;
        const sources = new Set(rows.map((r) => r.source));
        const entries = Array.from(sources, (source) => {
          const file = source === "persistent" ? resolve(here, "project.jsx") : files[source];
          return source + ": () => import(" + JSON.stringify(file) + ")";
        });
        return {
          contents: path.endsWith("catalog")
            ? "export default " + JSON.stringify(rows)
            : "export default {" + entries.join(",") + "}",
          resolveDir: here,
          watchFiles: project
            ? [
                ...new Set([
                  resolve(project, "package.json"),
                  ...Object.values(files),
                  ...(watch?.watchFiles ?? []),
                ]),
              ]
            : [],
          watchDirs: watch?.watchDirs ?? [],
        };
      });
    },
  };
}
