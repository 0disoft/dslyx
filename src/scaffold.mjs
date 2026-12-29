import { recordPath, record, digest } from "./ownership.mjs";
import { common } from "./messages.mjs";
import { clientSource } from "../templates/client.mjs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
  readdirSync,
  writeFileSync,
} from "node:fs";

const root = fileURLToPath(new URL("../", import.meta.url));
const template = (name) => readFileSync(join(root, "templates", name + ".mjs"), "utf8");
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const layouts = ["settings", "list", "custom"];
const stat = (file) => lstatSync(file, { throwIfNoEntry: false });

function project(name, feature, persistent) {
  if (!/^dsh-[a-z0-9][a-z0-9-]*$/.test(name) || name.length > 100)
    throw Error("Use a directory named dsh-<lowercase-name>.");
  return {
    "locale/en.json": json({ meta: { title: name, description: "Settings for " + name } }),
    "locale/ko.json": json({ meta: { title: name, description: name + " 설정" } }),
    "package.json": json({
      name,
      version: "0.1.0",
      private: true,
      type: "module",
      exports: { ".": "./index.js", "./client": "./lib/client.js", "./package.json": "./package.json" },
      dsh: {
        manifestVersion: 1,
        bundle: { patch: "./cordis.patch.yml" },
        client: { platform: "web", inject: ["@deepseek-ai/dsh-client-ui-settings"] },
      },
      scripts: { build: "node build.mjs", typecheck: persistent ? "tsc -p tsconfig.json" : undefined },
      dependencies: persistent ? { "@deepseek-ai/schemastery": "3.20.2-alpha.3" } : undefined,
      devDependencies: { esbuild: "0.25.12", typescript: persistent ? "5.9.3" : undefined },
    }),
    ...(persistent
      ? {
          "tsconfig.json": json({
            compilerOptions: {
              allowJs: true,
              strict: true,
              noEmit: true,
              module: "NodeNext",
              target: "ES2023",
            },
            include: [
              "dslyx/definition.mjs",
              "*.mts",
              "*.ts",
              "*.mjs",
              "src/**/*.mjs",
              "src/**/*.mts",
              "src/**/*.ts",
            ],
            exclude: ["node_modules", "lib", ".dslyx"],
          }),
        }
      : {}),
    "cordis.patch.yml": "- insert:\n    - id: " + name + "\n      name: " + name + "\n",
    "index.js": persistent
      ? template("config").replace("PACKAGE_NAME", name)
      : 'export const name = "' + name + '";\nexport function apply() {}\n',
    "client.mjs": clientSource(name, feature, persistent),
    "build.mjs":
      (persistent ? 'import "./index.js";\nimport "./dslyx/settings.mjs";\n' : "") + template("build"),
    ".gitignore": "node_modules/\nlib/\n",
  };
}

export async function featureFiles(feature, persistent) {
  const entry = persistent ? "persistent" : feature;
  if (feature === "check") return { "dslyx.json": json({ locales: ["en", "zh"] }) };
  const { build } = await import("esbuild");
  const result = await build({
    absWorkingDir: root,
    stdin: {
      contents:
        "export { " +
        (persistent ? "persistent, validateCategories" : entry) +
        ' } from "./src/starter.mjs";',
      resolveDir: root,
    },
    bundle: true,
    format: "esm",
    write: false,
    minify: true,
  });
  const files = { ["dslyx/vendor/" + feature + ".mjs"]: result.outputFiles[0].text };
  if (persistent) {
    files["dslyx/definition.mjs"] = template("definition");
    files["dslyx/vendor/contract.d.mts"] = readFileSync(
      join(root, "templates/contract.d.mts"),
      "utf8",
    ).replace(
      "__COMMON_KEYS__",
      Object.keys(common.en)
        .map((key) => JSON.stringify(key))
        .join(" | "),
    );
    const schema = await build({
      absWorkingDir: root,
      entryPoints: ["src/schema.mjs"],
      bundle: true,
      format: "esm",
      write: false,
      minify: true,
    });
    files["dslyx/vendor/schema.mjs"] = schema.outputFiles[0].text;
  }
  if (feature === "language") {
    files["dslyx/vendor/language.d.mts"] =
      `export function language(ctx: unknown, React: unknown, id: string, messages?: Record<string, Record<string, string>>): {
  store: { t(key: string): string; setLanguage(locale: string): void };
  LanguagePicker: (props: { store: unknown; label?: string }) => import("react").ReactElement;
  useLanguage(store: unknown): { preference: string; locale: string; source: string };
};
`;
    return files;
  }
  files["dslyx/" + feature + ".mjs"] = template(entry);
  files["dslyx/" + feature + ".d.mts"] =
    `export function mount(ctx: unknown, React: unknown, id: string${persistent ? ", namespace?: string" : ""}): void;\n`;
  return files;
}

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

function classify(dir, file, content) {
  const target = safePath(dir, file);
  const meta = stat(target);
  if (!meta) return "create";
  if (meta.isFile() && readFileSync(target, "utf8") === content) return "unchanged";
  return "conflict";
}

export async function scaffold(command, directory, feature, write = false) {
  if (!["create", "add"].includes(command)) throw Error("Unknown scaffold command");
  const fresh = command === "create";
  if (!(fresh ? layouts : [...layouts, "language", "check"]).includes(feature))
    throw Error(
      "Invalid feature: " +
        feature +
        ". Choose " +
        (fresh ? layouts : [...layouts, "language", "check"]).join(", "),
    );
  const dir = resolve(directory);
  const existing = stat(dir);
  if (existing && !existing.isDirectory()) throw Error("Expected a project directory");
  if (!fresh && !stat(join(dir, "package.json"))?.isFile()) throw Error("Missing project package.json");
  const persistent = fresh && feature === "settings";
  const files = {
    ...(fresh ? project(basename(dir), feature, persistent) : {}),
    ...(await featureFiles(feature, persistent)),
  };
  const changes = Object.entries(files).map(([file, content]) => ({
    file,
    status: classify(dir, file, content),
  }));
  if (fresh && existing && readdirSync(dir).length && changes.some((c) => c.status === "create"))
    throw Error("Use an empty directory for create or use add for existing projects.");
  // An existing file without provenance must never become managed by re-running add.
  const metadata = recordPath(feature);
  const created = changes.filter((c) => c.status === "create");
  const tracked =
    created.length > 0 && (!stat(safePath(dir, metadata)) || created.length === changes.length);
  const plan = [...changes];
  if (tracked) {
    files[metadata] = json(
      record(feature, persistent, Object.fromEntries(created.map(({ file }) => [file, files[file]]))),
    );
    plan.push({ file: metadata, status: stat(safePath(dir, metadata)) ? "conflict" : "create" });
  }
  const blocked = plan.some((c) => c.status === "conflict");
  if (write && !blocked) writeChanges(dir, plan, files);
  return {
    dir,
    feature,
    changes: plan,
    blocked,
    written: write && !blocked ? created.length : 0,
    recordWritten: Boolean(write && !blocked && tracked),
  };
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
