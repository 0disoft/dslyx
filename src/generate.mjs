import { parseProjectJson } from "./check-file.mjs";
import { readFileSync, readdirSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import ts from "typescript";
import { stat, safePath, writeChanges } from "./project-files.mjs";
import { digest, isDigest, version } from "./ownership.mjs";
import { connectionGuide } from "./generate-guide.mjs";
import { connectionChanges, receipt } from "./connection.mjs";
import { slotTraceBudget } from "./slot-trace.mjs";
import { wiring } from "./doctor.mjs";

const names = new Map([
  ["settings", "settings.section"],
  ["sidebar", "sidebar.panellist"],
  ["main", "main"],
  ["composer", "conversation.input.right"],
]);
const moduleFile = "dslyx/surfaces.mjs";
const typesFile = "dslyx/surfaces.d.mts";
const hostFile = "dslyx/surface-host.mjs";
const record = ".dslyx/surfaces.json";
const outputs = [moduleFile, typesFile, hostFile];
const identifier = /^[a-z0-9][a-z0-9._-]*$/;
const json = (value) => JSON.stringify(value, null, 2);

function read(dir, file) {
  const path = safePath(dir, file);
  const meta = stat(path);
  if (!meta) return;
  if (!meta.isFile()) throw Error("Expected a regular file: " + file);
  return readFileSync(path, "utf8");
}

function metadata(file, text, kind, folder) {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function fail(message) {
    return Error(file + ": " + message);
  }
  if (ast["parseDiagnostics"].length) throw fail("Invalid TSX");
  const has = (node, flag) => node.modifiers?.some((m) => m.kind === flag);
  const defaults = ast.statements.filter(
    (s) => has(s, ts.SyntaxKind.DefaultKeyword) || ts.isExportAssignment(s),
  );
  const component = defaults[0];
  if (
    defaults.length !== 1 ||
    !ts.isFunctionDeclaration(component) ||
    !component.body ||
    component.asteriskToken ||
    has(component, ts.SyntaxKind.AsyncKeyword) ||
    component.parameters.length > 1
  )
    throw fail("Use export default function View(props) { ... }");
  const declarations = ast.statements.flatMap((s) =>
    ts.isVariableStatement(s) && has(s, ts.SyntaxKind.ExportKeyword)
      ? s.declarationList.declarations.filter((d) => d.name.getText() === "meta")
      : [],
  );
  if (kind === "main") {
    if (declarations.length) throw fail("Define meta on sidebar.tsx only");
    return;
  }
  const decl = declarations[0];
  if (
    declarations.length !== 1 ||
    !(decl.parent.flags & ts.NodeFlags.Const) ||
    !decl.initializer ||
    !ts.isObjectLiteralExpression(decl.initializer)
  )
    throw fail("Expected export const meta = { ... }");
  const props = new Map();
  for (const p of decl.initializer.properties) {
    if (!ts.isPropertyAssignment(p)) throw Error(file + ": Expected literal metadata properties");
    const key = p.name.getText().replace(/^(['"])(.*)\1$/, "$2");
    const val = p.initializer;
    if (
      props.has(key) ||
      !["id", "label", "order", ...(kind === "settings" ? ["namespace"] : [])].includes(key)
    )
      throw fail("Duplicate or unsupported metadata: " + key);
    if (key === "order") {
      if (!ts.isNumericLiteral(val) || !Number.isSafeInteger(Number(val.text)))
        throw fail("Expected a non-negative integer order");
      props.set(key, Number(val.text));
    } else {
      if (
        !ts.isStringLiteral(val) ||
        !val.text.trim() ||
        (key !== "label" && !identifier.test(val.text))
      )
        throw fail("Expected a static " + key + " string");
      props.set(key, val.text);
    }
  }
  if (kind === "settings" && !props.has("namespace"))
    throw fail("Specify a storage namespace independently of the settings id");
  const id = props.get("id") ?? folder;
  return {
    id,
    label: props.get("label") ?? id,
    order: props.get("order") ?? 90,
    ...(kind === "settings" ? { namespace: props.get("namespace") } : {}),
  };
}

export function surfaceSource(plan, registrations, slot, id) {
  const matches = registrations.filter((row) => row.slot === slot && row.id === id);
  const current = plan.changes.every(
    ({ file, status }) => (file !== moduleFile && file !== hostFile) || status === "unchanged",
  );
  return {
    matches,
    current,
    linked: current && matches.length === 1 && matches[0].file === moduleFile,
  };
}

export class DuplicateSlot extends Error {}

function discover(dir, existing, session) {
  const root = join(dir, "surfaces");
  session?.dirs.add(root);
  if (!stat(root)) return [];
  if (!stat(root).isDirectory()) throw Error("Unsafe surfaces directory");
  const rows = [];
  const generated = new Set();
  const seen = new Set();
  for (const { file, slot, id } of existing) {
    const key = slot + ":" + id;
    if (file === moduleFile) {
      if (generated.has(key))
        throw new DuplicateSlot("Duplicate slot " + key + ". Call mountSurfaces only once.");
      generated.add(key);
    } else seen.add(key);
  }
  for (const folder of readdirSync(root).sort()) {
    const path = join(root, folder);
    const meta = stat(path);
    if (meta.isSymbolicLink()) throw Error("Unsafe surface link: " + folder);
    if (!meta.isDirectory()) continue;
    session?.dirs.add(path);
    const group = new Map();
    for (const [kind, slot] of names) {
      const file = "surfaces/" + folder + "/" + kind + ".tsx";
      session?.files.add(join(dir, file));
      const text = read(dir, file);
      if (text === undefined) continue;
      if (!identifier.test(folder)) throw Error("Invalid surface directory: " + folder);
      const prior = session?.views.get(file);
      const meta = prior?.text === text ? prior.meta : metadata(file, text, kind, folder);
      session?.views.set(file, { text, meta });
      group.set(kind, { kind, slot, file, ...meta });
    }
    if (group.has("main") !== group.has("sidebar"))
      throw Error("Expected both sidebar.tsx and main.tsx in surfaces/" + folder);
    for (const row of group.values()) {
      if (row.kind === "main") row.id = group.get("sidebar").id;
      const key = row.slot + ":" + row.id;
      if (seen.has(key)) throw new DuplicateSlot("Duplicate slot " + key + " at " + row.file);
      seen.add(key);
      rows.push(row);
    }
  }
  return rows;
}

// Each registration traces the register helper, inject callback, options and spread.
const registrationsPerGroup = Math.floor(slotTraceBudget / 4);

function mountSource(rows) {
  const groups = [[]];
  let start = 0;
  rows.forEach(({ kind, slot, id, label, order, namespace }, i) => {
    // Keep a sidebar and its main in the same function.
    if (i - start + (kind === "sidebar" ? 2 : 1) > registrationsPerGroup) {
      groups.push([]);
      start = i;
    }
    const calls = groups.at(-1);
    const key = "id" + (kind === "main" ? i - 1 : i);
    if (kind !== "main") calls.push(`  const ${key} = ${JSON.stringify(id)};`);
    const title = label === id ? key : JSON.stringify(label);
    const options =
      kind === "main"
        ? `key: ${key}`
        : kind === "composer"
          ? `id: ${key}, order: ${order}`
          : `id: ${key}, label: () => ${title}, order: ${order}`;
    const props =
      namespace === undefined
        ? `id: ${key}`
        : `id: ${key}, namespace: ${JSON.stringify(namespace)}`;
    calls.push(`  register(${JSON.stringify(slot)}, { ${options} }, View${i}, { ${props} });`);
  });
  const body = (calls) =>
    calls.length
      ? `  const register = (name, options, View, props) => {
    const component = (hostProps) => React.createElement(View, { ...hostProps, ...props, ctx, React });
    ctx.slots.inject(name, () => ctx.slots.register({ name, ...options }, component));
  };
${calls.join("\n")}`
      : "";
  const entry = "export function mountSurfaces(ctx, React) {\n";
  if (groups.length === 1) return entry + body(groups[0]) + "\n}\n";
  return (
    groups
      .map((calls, i) => `function mountGroup${i}(ctx, React) {\n${body(calls)}\n}\n`)
      .join("") +
    entry +
    groups.map((_, i) => `  mountGroup${i}(ctx, React);\n`).join("") +
    "}\n"
  );
}

function render(rows, session) {
  const list = json(rows);
  if (session?.rendered?.list === list) return session.rendered.files;
  const imports = rows.map(({ file }, i) => "import View" + i + ' from "../' + file + '";');
  const header = "// Generated by dslyx generate. Edit surfaces/ and regenerate.\n";
  const source =
    header + imports.join("\n") + "\nexport const surfaces = " + list + ";\n" + mountSource(rows);
  const types =
    header +
    "export declare const surfaces: readonly " +
    list +
    ";\n" +
    'export type Surface = typeof surfaces[number];\nexport type SurfaceId = Surface["id"];\n' +
    "export interface SurfaceProps<Context, Runtime> { ctx: Context; React: Runtime; id: SurfaceId; namespace?: string }\n" +
    "export declare function mountSurfaces<Result>(\n" +
    "  ctx: { slots: {\n" +
    "    inject(name: string, setup: () => () => void): unknown;\n" +
    "    register: (options: { name: string }, component: () => NoInfer<Result>) => () => void;\n" +
    "  } },\n" +
    "  React: { createElement(view: () => null, props: object): Result },\n" +
    "): void;\n";
  const files = {
    [moduleFile]: source,
    [typesFile]: types,
    [hostFile]: readFileSync(new URL("./host.mjs", import.meta.url), "utf8"),
  };
  files[record] =
    json({
      format: 1,
      generatedBy: version,
      files: Object.fromEntries(outputs.map((file) => [file, digest(files[file])])),
    }) + "\n";
  if (session) session.rendered = { list, files };
  return files;
}

function commit(dir, changes, files) {
  const temp = mkdtempSync(join(dir, ".dslyx-generate-"));
  const plan = changes.map((change, i) => ({ ...change, backup: basename(temp) + "/" + i }));
  try {
    writeChanges(dir, plan, files);
  } catch (error) {
    try {
      if (!readdirSync(temp).length) rmdirSync(temp);
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        error.message + " | Cleanup failed at " + temp + ": " + cleanup.message,
        { cause: error },
      );
    }
    throw error;
  }
  try {
    for (const { backup, expected } of plan) {
      if (!expected) continue;
      if (digest(read(dir, backup)) !== expected)
        throw Error("Preserved changed backup: " + backup);
      unlinkSync(join(dir, backup));
    }
    rmdirSync(temp);
  } catch (error) {
    throw Error("Generated files committed. Cleanup failed at " + temp + ": " + error.message, {
      cause: error,
    });
  }
}

export function generate(
  directory,
  { write = false, rollback = false, connect = false, apply = undefined } = {},
  session = undefined,
) {
  if ((connect && write) || (apply !== undefined && (!connect || !isDigest(apply))))
    throw Error(
      "Use --connect [--rollback] to preview, then repeat with --apply <reviewed SHA-256>. Do not use --write.",
    );
  const dir = resolve(directory);
  if (!stat(dir)?.isDirectory()) throw Error("Expected a project directory");
  if (session) {
    session.files = new Set(["package.json", ...outputs, record].map((file) => join(dir, file)));
    session.dirs = new Set();
  }
  const saved = connect || rollback ? read(dir, receipt) : undefined;
  if (rollback && saved !== undefined && !connect)
    throw Error("Preview --connect --rollback before removing managed connections.");
  if (saved === "") throw Error("Empty connection receipt.");
  if (
    !connect &&
    !rollback &&
    parseProjectJson(read(dir, "package.json") ?? "{}", "package.json")?.dslyx?.surfaces !== true
  )
    throw Error("Opt in with dslyx.surfaces = true in package.json before generating");
  const prior = read(dir, record);
  const data = prior === undefined ? null : parseProjectJson(prior, record);
  if (
    prior !== undefined &&
    (data?.format !== 1 ||
      typeof data.generatedBy !== "string" ||
      !data.files ||
      Object.keys(data.files).length !== outputs.length ||
      !outputs.every((f) => isDigest(data.files[f])))
  )
    throw Error("Invalid surface ownership record: " + record);
  const project = rollback && !connect ? null : wiring(dir, undefined, session);
  const { entry, info, pkg } = project ?? { entry: null, info: null, pkg: null };
  const guide = project && connectionGuide(project);
  const next = guide?.next ?? ["Remove the mountSurfaces call and import from your client."];
  const surfaces = rollback ? [] : discover(dir, info?.registrations ?? [], session);
  if (session) {
    const active = new Set(surfaces.map((s) => s.file));
    for (const file of session.views.keys()) if (!active.has(file)) session.views.delete(file);
  }
  const files = rollback ? {} : render(surfaces, session);
  const changes = [...outputs, record].map((file) => {
    const current = read(dir, file);
    const expected = current === undefined ? undefined : digest(current);
    const owned = file === record || (!!data && data.files[file] === expected);
    const status =
      current === undefined
        ? rollback
          ? "absent"
          : "create"
        : !owned
          ? "conflict"
          : rollback
            ? "remove"
            : current === files[file]
              ? "unchanged"
              : "replace";
    return { file, status, expected };
  });
  const blocked = changes.some((c) => c.status === "conflict");
  const inject = pkg?.dsh?.client?.inject;
  const needsSettings =
    surfaces.some((row) => row.kind === "settings") &&
    !(Array.isArray(inject) && inject.includes("@deepseek-ai/dsh-client-ui-settings"));
  if (connect) {
    const created = changes.every((c) => c.status === "create");
    const ready = !!saved || created || changes.every((c) => c.status === "unchanged");
    const plan =
      !blocked &&
      !(saved && needsSettings) &&
      ready &&
      connectionChanges(project, guide.site, surfaces, saved, rollback, created);
    if (!plan) {
      if (apply) throw Error("No matching connection plan. Preview again.");
      const reason = rollback
        ? "No removable connection."
        : saved && needsSettings
          ? "Settings now require @deepseek-ai/dsh-client-ui-settings in dsh.client.inject. Review --connect --rollback, then reconnect with the settings file present."
          : "Manual review required. Check the build, slots, entry and generated outputs.";
      return {
        dir,
        entry,
        surfaces,
        changes: [],
        blocked: true,
        written: 0,
        patches: [],
        next: [reason, ...(rollback ? [] : next)],
      };
    }
    if (rollback && !plan.created) changes.length = 0;
    changes.push(...plan.changes);
    Object.assign(files, plan.files);
    const pending = changes.filter((c) => ["create", "replace", "remove"].includes(c.status));
    const token = pending.length
      ? digest(
          JSON.stringify({
            dir,
            rollback,
            changes,
            files,
            views: surfaces.map((s) => digest(read(dir, s.file))),
            build: plan.build,
            data: plan.data,
          }),
        )
      : null;
    if (apply && token !== apply)
      throw Error("Connection plan changed. Preview again before applying.");
    if (apply) commit(dir, pending, files);
    return {
      dir,
      entry,
      surfaces,
      changes,
      blocked: false,
      written: apply ? pending.length : 0,
      patches: plan.patches,
      token: apply ? null : token,
      next: [
        apply
          ? rollback
            ? "Connection removed."
            : "Connection applied. Rebuild and verify --strict-surfaces."
          : token
            ? "Review the diff and repeat with --apply " + token
            : "No changes.",
      ],
    };
  }
  const pending = changes.filter((c) => ["create", "replace", "remove"].includes(c.status));
  const written = write && !blocked ? pending.length : 0;
  if (written) commit(dir, pending, files);
  if (needsSettings)
    next.push("Append @deepseek-ai/dsh-client-ui-settings to package.json dsh.client.inject.");
  return { dir, entry, surfaces, changes, blocked, written, next };
}
