import { layouts } from "./features.mjs";
import { lstatSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";
import { createGraph, location, walk } from "./modules.mjs";
import { traceSlots } from "./slot-trace.mjs";
import { digest, recordPath, validateRecord } from "./ownership.mjs";
import { parseProjectJson, readOptionalFile } from "./check-file.mjs";

const layoutFiles = new Set(layouts.map((name) => "dslyx/" + name + ".mjs"));
const surfaceHost = readFileSync(new URL("./host.mjs", import.meta.url), "utf8");
const plugin = "@deepseek-ai/dsh-client-ui-settings";
const literal = (n) => (n && ts.isStringLiteralLike(n) ? n.text : undefined);
const prop = (obj, key) => obj?.properties?.find((p) => p.name?.text === key);
const exported = (n) => n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
function project(dir) {
  return (path) => {
    if (
      !path ||
      path.includes("\\") ||
      path.includes(":") ||
      path.startsWith("/") ||
      path.split("/").includes("..")
    )
      return;
    let parent = dir;
    for (const part of path.split("/").slice(0, -1)) {
      parent = join(parent, part);
      if (!lstatSync(parent, { throwIfNoEntry: false })?.isDirectory()) return;
    }
    return readOptionalFile(join(dir, path));
  };
}
function parse(path, source) {
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  if (ast["parseDiagnostics"].length) return;
  return ast;
}
function variables(ast, exportsOnly = false) {
  const vars = new Map();
  for (const s of ast.statements)
    if (
      ts.isVariableStatement(s) &&
      (!exportsOnly || exported(s)) &&
      s.declarationList.flags & ts.NodeFlags.Const
    )
      for (const d of s.declarationList.declarations) vars.set(d.name.getText(), d.initializer);
  return vars;
}
function inspect(ast, path, graph) {
  const mounts = new Map();
  const registrations = [];
  for (const s of ast.statements) {
    if (!ts.isImportDeclaration(s) || s.importClause?.isTypeOnly) continue;
    const spec = literal(s.moduleSpecifier);
    const bindings = s.importClause?.namedBindings;
    if (!spec || !bindings || !ts.isNamedImports(bindings)) continue;
    const file = posix.join(posix.dirname(path), spec);
    for (const b of bindings.elements) {
      const key = (b.propertyName ?? b.name).text;
      if (b.isTypeOnly || !spec.startsWith(".")) continue;
      if (key === "mount" && layoutFiles.has(file))
        mounts.set(b.name.text, file);
    }
  }
  const value = (n) => literal(graph.resolve(n));
  const memberValue = (obj, key) => {
    const member = prop(obj, key);
    if (!member) return;
    return member.initializer ?? (ts.isShorthandPropertyAssignment(member) ? member.name : member);
  };
  const root = graph.exported(ast, "apply");
  let apply = root.node;
  let inject = graph.exported(ast, "inject").node;
  if (!apply && !graph.index(ast).exports.has("apply")) {
    const plugin = graph.exported(ast, "default");
    if (
      plugin.node &&
      ts.isObjectLiteralExpression(plugin.node) &&
      !plugin.node.properties.some((p) => ts.isSpreadAssignment(p))
    ) {
      const member = memberValue(plugin.node, "apply");
      if (member) {
        const body = graph.trace(member);
        apply = body.node;
        root.via.push(...plugin.via, ...body.via);
        inject = graph.resolve(memberValue(plugin.node, "inject"));
      }
    }
  }
  let factoryCount = 0;
  // Standalone bundles return a plugin object from the loader factory.
  if (!apply && !graph.index(ast).exports.has("apply"))
    walk(ast, (n) => {
      if (
        ts.isReturnStatement(n) &&
        n.expression &&
        ts.isObjectLiteralExpression(n.expression) &&
        ts.isMethodDeclaration(n.parent.parent) &&
        n.parent.parent.name.getText() === "factory"
      ) {
        factoryCount++;
        apply = prop(n.expression, "apply");
        inject = prop(n.expression, "inject")?.initializer;
      }
    });
  const services = !inject
    ? graph.index(ast).exports.has("inject")
      ? null
      : []
    : ts.isArrayLiteralExpression(inject) && inject.elements.every((x) => value(x) !== undefined)
      ? inject.elements.map(value)
      : null;
  const ctx = apply?.parameters?.[0]?.name.getText();
  const settings = [],
    sidebar = [],
    forms = [];
  let uncertain =
    !ctx || !apply?.body || mounts.size > 1 || (ctx && !ts.isIdentifier(apply.parameters[0].name));
  const directServices = new Set();
  let settingsInject = false;
  const active = new Set();
  let calls = 0;
  /** @param {readonly ts.Expression[]} [argsAtCall] */
  function follow(fn, ctx, path, argsAtCall = []) {
    active.add(fn);
    const traced = traceSlots(fn, graph, path, services, argsAtCall);
    if (traced.uncertain) uncertain = true;
    for (const row of traced.registrations) {
      registrations.push(row);
      if (row.slot === "settings.section") settings.push({ id: row.id });
      if (row.slot === "sidebar.panellist") sidebar.push({ id: row.id });
    }
    walk(fn.body, (n) => {
      if (!ts.isCallExpression(n)) return;
      const call = n.expression.getText();
      const args = n.arguments;
      const target = graph.trace(n.expression);
      const direct =
        traced.reached.has(n) &&
        (n === fn.body || (ts.isExpressionStatement(n.parent) && n.parent.parent === fn.body));
      if (direct) {
        for (const service of ["slots", "locale", "configForms"])
          if (call.startsWith(ctx + "." + service + ".")) directServices.add(service);
      }
      const route = () => [...path, location(n), ...target.via];
      function slot(slot, id) {
        if (!slot || !id) {
          graph.report(n, "dynamic-registration");
          return;
        }
        registrations.push({ slot, id, ...location(n), path: route() });
      }
      const helper = target.node;
      const origin = helper?.getSourceFile().fileName;
      const mountFile =
        (fn === apply && ts.isIdentifier(n.expression) && graph.lookup(n.expression)?.site
          ? mounts.get(call)
          : undefined) ??
        (origin &&
        /^dslyx\/(settings|custom|list)\.mjs$/.test(origin) &&
        helper.name?.text === "mount"
          ? origin
          : undefined);
      if (call === ctx + ".slots.inject" && value(args[0]) === "settings.section")
        settingsInject = true;
      if (
        ((target.external === "dslyx/host" && target.symbol === "registerSurfaces") ||
          (origin === "dslyx/surface-host.mjs" &&
            helper.name?.text === "registerSurfaces" &&
            helper.getSourceFile().text === surfaceHost)) &&
        args[0]?.getText() === ctx
      ) {
        const options = graph.resolve(args[1]);
        if (
          !options ||
          !ts.isObjectLiteralExpression(options) ||
          options.properties.some((p) => ts.isSpreadAssignment(p))
        ) {
          uncertain = true;
          return;
        }
        const id = prop(options, "id");
        const row = { id: value(id?.initializer ?? id?.name) ?? null };
        if (!direct) {
          uncertain = true;
          graph.report(n, "indirect-call");
          return;
        }
        if (prop(options, "settings")) {
          settings.push(row);
          slot("settings.section", row.id);
        }
        if (prop(options, "sidebar")) {
          sidebar.push(row);
          slot("sidebar.panellist", row.id);
          slot("main", row.id);
        }
        if (prop(options, "composer")) slot("conversation.input.right", row.id);
        return;
      }
      if (mountFile) {
        if (n.questionDotToken || !direct || args[0]?.getText() !== ctx || !args[1])
          uncertain = true;
        else if (graph.lookup(n.expression)?.blocked) uncertain = true;
        else if (helper?.name?.text === "mount" && origin === mountFile)
          slot("settings.section", value(args[2]));
        else graph.report(n, "unverified-mount");
        if (!direct) graph.report(n, "indirect-call");
        const namespace = args[3] && value(args[3]);
        if (args[3] && !namespace) uncertain = true;
        settings.push({
          id: value(args[2]) ?? null,
          file: mountFile,
          ...(args[3] ? { namespace: namespace ?? null } : {}),
        });
      } else if (call === ctx + ".slots.register") {
        return;
      } else if (
        args[0]?.getText() === ctx &&
        helper &&
        (ts.isFunctionDeclaration(helper) ||
          ts.isArrowFunction(helper) ||
          ts.isFunctionExpression(helper))
      ) {
        if (
          origin === "dslyx/surfaces.mjs" &&
          helper.name?.text === "mountSurfaces" &&
          (!args[1] ||
            ts.isSpreadElement(args[1]) ||
            args[1].kind === ts.SyntaxKind.NullKeyword ||
            ts.isVoidExpression(args[1]) ||
            args[1].getText() === "undefined")
        ) {
          uncertain = true;
          graph.report(n, "missing-react-runtime");
          return;
        }
        const param = helper.parameters[0]?.name;
        if (
          !direct ||
          !helper.body ||
          !param ||
          !ts.isIdentifier(param) ||
          helper.asteriskToken ||
          active.has(helper) ||
          active.size >= 64 ||
          ++calls > 512
        ) {
          uncertain = true;
          graph.report(
            n,
            active.has(helper)
              ? "cycle"
              : calls > 512 || active.size >= 64
                ? "analysis-limit"
                : "indirect-call",
          );
          return;
        }
        follow(helper, param.text, [...route(), location(helper)], args);
      } else if (call === ctx + ".configForms.get") forms.push(value(args[0]) ?? null);
      else if (
        args.some((a) => a.getText() === ctx) ||
        call.endsWith(".registerPages") ||
        call.startsWith(ctx + ".slots[") ||
        call.startsWith(ctx + "[") ||
        call.startsWith(ctx + "?.slots") ||
        call === "mount" ||
        call.endsWith(".slots.register")
      ) {
        uncertain = true;
        graph.report(n, "unresolved-call");
      }
    });
    active.delete(fn);
  }
  if (apply?.body && ctx && ts.isIdentifier(apply.parameters[0].name))
    follow(apply, ctx, [...root.via, location(apply)]);
  return {
    applySite: () =>
      !apply || factoryCount > 1
        ? undefined
        : {
            apply,
            scopes: graph.index(apply.getSourceFile()).bindings,
          },
    registrations,
    directServices: [...directServices],
    services,
    settings,
    sidebar,
    forms,
    uncertain: uncertain || (settingsInject && !settings.length),
    ctx,
    hasImport: mounts.size > 0,
    binding: mounts.keys().next().value,
  };
}

function hasConfig(path, source, kit) {
  const ast = parse(path, source);
  if (!ast) return false;
  const config = variables(ast, true).get("Config");
  const prefix = kit ? "../../dslyx/" : "./dslyx/";
  function imports(name, file) {
    return ast.statements.some(
      (s) =>
        ts.isImportDeclaration(s) &&
        literal(s.moduleSpecifier) === prefix + file &&
        s.importClause?.namedBindings &&
        ts.isNamedImports(s.importClause.namedBindings) &&
        s.importClause.namedBindings.elements.some(
          (e) => e.name.text === name && !e.propertyName && !e.isTypeOnly,
        ),
    );
  }
  return (
    config &&
    ts.isCallExpression(config) &&
    config.expression.getText() === "createConfig" &&
    config.arguments[1]?.getText() === "categories" &&
    imports("categories", "definition.mjs") &&
    imports("createConfig", "vendor/schema.mjs")
  );
}

const bundled = (name) =>
  readFileSync(new URL("../templates/" + name + ".mjs", import.meta.url), "utf8");

// Digests of previous source layouts, scoped to the exact entry and binding contract.
// Never extend this list from metadata read in the diagnosed project.
const history = [
  ["custom", "2747787", "a5273464647996ed18d02035e29f85440914653821e4d7e9e30396aa1bdfa7bb"],
  ["persistent", "f0bf1ca", "1214c4694a76e43421c98d672b28c6a8f195381d02f53f4623c67bf541e6d775"],
];

const explanations = {
  "unsafe-record": "Check the generation record path. Links and non-regular records are not read.",
  "unsupported-format": "Use a CLI that understands this generation record format.",
  "invalid-record": "Check the generation record structure, feature and storage mode.",
  "record-mismatch": "Compare the module and its generation record with the original project.",
  "unrecognized-source": "Review the edited or unsupported mount implementation manually.",
};

function identifyTemplate(dir, read, file, source, vendor) {
  const feature = posix.basename(file, ".mjs");
  const sum = digest(source);
  const names = feature === "settings" ? ["settings", "persistent"] : [feature];
  const current = names.find((name) => source === bundled(name));
  const previous = history.find(([name, , hash]) => names.includes(name) && hash === sum);
  const name = current ?? previous?.[0];
  const generation = current ? "current" : previous?.[1];
  const path = recordPath(feature);
  const result = { file, generation, record: "invalid" };
  const reject = (reason) => ({ ...result, reason });
  const parent = lstatSync(join(dir, ".dslyx"), { throwIfNoEntry: false });
  if (parent && !parent.isDirectory()) return reject("unsafe-record");
  const meta = lstatSync(join(dir, path), { throwIfNoEntry: false });
  if (meta) {
    if (!meta.isFile()) return reject("unsafe-record");
    const text = read(path);
    if (text === undefined) return reject("unsafe-record");
    let data;
    try {
      data = JSON.parse(text);
      if (data?.format !== 1) return reject("unsupported-format");
      validateRecord(data, feature);
    } catch {
      return reject("invalid-record");
    }
    const entry = data.files[file];
    if (
      !entry ||
      entry.original !== sum ||
      entry.sha256 !== sum ||
      entry.version !== data.generatedBy
    )
      return reject("record-mismatch");
    const runtime = "dslyx/vendor/" + feature + ".mjs";
    if (vendor && data.files[runtime]?.sha256 !== digest(vendor)) return reject("record-mismatch");
    if (name && data.persistent !== (name === "persistent")) return reject("invalid-record");
    result.record = "matched";
  } else result.record = "absent";
  if (!name) return reject("unrecognized-source");
  return { ...result, kind: name === "persistent" ? "persistent" : "demo" };
}

export function wiring(dir, graph = undefined, session = undefined) {
  const load = project(dir);
  const read = session
    ? (file) => {
        if (!file.split("/").includes("..")) session.files.add(join(dir, file));
        return load(file);
      }
    : load;
  const json = read("package.json");
  if (!json && !graph) throw Error("Expected a regular package.json in " + dir);
  const pkg = json ? parseProjectJson(json, "package.json") : {};
  const config = read("tsdown.config.ts");
  const build = config && parse("tsdown.config.ts", config);
  let kit = false;
  if (build && read("src/client/index.tsx") !== undefined)
    walk(build, (n) => {
      if (
        ts.isPropertyAssignment(n) &&
        n.name.getText() === "entry" &&
        literal(prop(n.initializer, "client")?.initializer)?.replace(/^\.\//, "") ===
          "src/client/index.tsx"
      )
        kit = true;
    });
  const target = pkg.exports?.["./client"];
  const choices = kit
    ? ["src/client/index.tsx"]
    : [
        "client.mjs",
        "client.js",
        "client/panel.js",
        "src/client/index.ts",
        "src/client/index.js",
        "src/client/index.tsx",
        "src/client.ts",
        "src/client.tsx",
        "src/client.mjs",
        "src/client.js",
      ];
  if (
    !kit &&
    typeof target === "string" &&
    /^\.\/[\w./-]+\.[cm]?[jt]sx?$/.test(target) &&
    !/^\.\/(lib|dist)\//.test(target)
  )
    choices.push(target.slice(2));
  const files = [...new Set(choices)].filter((f) => read(f) !== undefined);
  const entry = files.length === 1 ? files[0] : null;
  const format = kit
    ? "dsh-kit"
    : pkg.type === "module" || entry?.endsWith(".mjs")
      ? "esm"
      : "unknown";
  const previous = session?.analysis;
  let info, ast;
  if (
    previous &&
    previous.entry === entry &&
    [...previous.inputs].every(([file, input]) => read(file) === input.text)
  ) {
    info = previous.info;
  } else {
    // Include negative lookups so a newly created import candidate invalidates the graph.
    const inputs = new Map();
    let priorInputs = previous?.inputs;
    graph ??= createGraph((file) => {
      if (!inputs.has(file)) {
        const text = read(file);
        const prior = priorInputs?.get(file);
        const source =
          text === undefined ? undefined : prior?.text === text ? prior.source : parse(file, text);
        inputs.set(file, { text, source });
      }
      return inputs.get(file).source;
    });
    ast = entry && graph.load(entry);
    info = ast && inspect(ast, entry, graph);
    priorInputs = undefined;
    if (session) session.analysis = { entry, inputs, info };
  }
  const mount = info?.settings.find((s) => s.file);
  const file = mount?.file ?? "dslyx/settings.mjs";
  const source = read(file);
  const vendor =
    mount && source !== undefined ? read(file.replace("dslyx/", "dslyx/vendor/")) : undefined;
  if (session && mount) session.files.add(join(dir, recordPath(posix.basename(file, ".mjs"))));
  const template =
    mount && source !== undefined ? identifyTemplate(dir, read, file, source, vendor) : undefined;
  if (mount && (!vendor || !template || "reason" in template)) {
    info = {
      ...info,
      registrations: info.registrations.filter(
        (r) => r.slot !== "settings.section" || r.id !== mount.id,
      ),
    };
    if (ast) graph.report(ast, "unverified-mount");
  }
  return {
    read,
    pkg,
    kit,
    files,
    entry,
    format,
    info,
    config,
    mount,
    file,
    source,
    vendor,
    template,
  };
}

export function doctor(dir) {
  const {
    read,
    pkg,
    kit,
    files,
    entry,
    format,
    info,
    config,
    mount,
    file,
    source,
    vendor,
    template,
  } = wiring(dir);
  const { settings = [], sidebar = [], forms = [], services = null } = info ?? {};
  const issues = [],
    diagnostics = [],
    next = [];
  function issue(code, path, message, targets = undefined) {
    issues.push(message);
    diagnostics.push({ code, file: path ?? "package.json", ...(targets && { targets }) });
  }
  const kind = template && "kind" in template ? template.kind : undefined;
  const persistent = kind === "persistent";
  const demo = kind === "demo";
  const required = [
    "slots",
    ...(!settings.length || mount ? ["locale"] : []),
    ...(persistent || forms.length ? ["configForms"] : []),
  ];
  const missing = required.filter((s) => !services?.includes(s));
  const manifest = pkg.dsh?.client?.inject;
  const injected = Array.isArray(manifest) && manifest.includes(plugin);
  let unknown =
    !pkg.name ||
    (config !== undefined && !kit) ||
    !info ||
    info.uncertain ||
    !services ||
    format === "unknown" ||
    [...settings, ...sidebar].some((s) => !s.id);
  let storage = demo && !unknown ? "demo" : "unknown";
  if (sidebar.length) next.push("Keep the existing sidebar. Do not register it again.");
  const duplicates = [settings, sidebar].flatMap((rows, slot) => {
    const seen = new Set();
    const ids = [];
    for (const { id } of rows) {
      if (id && seen.has(id)) ids.push((slot ? "sidebar." : "settings.") + id);
      seen.add(id);
    }
    return ids;
  });
  const conflict = !info?.uncertain && duplicates.length > 0;
  if (conflict)
    issue("duplicate-registration", entry, "Duplicate registration in the same slot.", duplicates);
  if (settings.length || source !== undefined || info?.hasImport) {
    if (!settings.length && !unknown)
      issue("missing-mount", entry, "Settings module is not mounted in apply.");
    if (services && missing.length && (!unknown || settings.length))
      issue(
        "missing-services",
        entry,
        "Add client inject services: " + missing.join(", "),
        missing,
      );
    if (!injected && (!unknown || settings.length))
      issue(
        "missing-inject",
        "package.json",
        "Append " + plugin + " to package.json dsh.client.inject.",
      );
  }
  if (mount) {
    if (source === undefined) issue("missing-module", file, "Missing " + file);
    else if (template && "reason" in template) {
      unknown = true;
      next.push(file + ": " + explanations[template.reason]);
    } else if (!vendor) issue("missing-vendor", file, "Missing vendor module for " + file);
  }
  if (persistent) {
    const host = kit ? "src/host/index.ts" : "index.js";
    const hostSource = read(host);
    const patch = read("cordis.patch.yml");
    const row = patch
      ?.split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    const formId =
      row?.length === 3 && row[0] === "- insert:" && row[2] === "name: " + pkg.name
        ? /^- id: ([\w.-]+)$/.exec(row[1])?.[1]
        : undefined;
    const namespace = Object.hasOwn(mount, "namespace") ? mount.namespace : mount.id;
    forms.push(namespace);
    if (!patch && pkg.dsh?.bundle?.patch === "./cordis.patch.yml")
      issue("missing-patch", "cordis.patch.yml", "Check the missing cordis.patch.yml.");
    if (!read("dslyx/definition.mjs") || !read("dslyx/vendor/schema.mjs"))
      issue(
        "missing-schema",
        "dslyx/definition.mjs",
        "Missing shared definition or schema module.",
      );
    if (formId && formId !== namespace && namespace)
      issue(
        "form-id-mismatch",
        "cordis.patch.yml",
        "Check the ConfigForm ID against cordis.patch.yml.",
      );
    const hostAst = hostSource && parse(host, hostSource);
    if (
      !hostSource ||
      (hostAst &&
        !variables(hostAst, true).has("Config") &&
        !hostAst.statements.some(
          (s) =>
            ts.isExportDeclaration(s) ||
            (exported(s) &&
              (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) &&
              s.name?.text === "Config"),
        ))
    )
      issue("missing-config", host, "Check the host Config export in " + host);
    else if (
      hasConfig(host, hostSource, kit) &&
      formId &&
      pkg.dsh?.bundle?.patch === "./cordis.patch.yml" &&
      !issues.length &&
      !unknown
    )
      storage = "wired";
  }
  if (persistent && storage === "unknown")
    next.push("Verify the host Config export and ConfigForm ID before saving.");
  if (conflict) next.push("Remove the duplicate call before registering anything else.");
  else if (settings.length && !unknown)
    next.push("Reuse the existing settings registration. Do not add a second mount.");
  else if (!unknown && (source === undefined || source === bundled("settings"))) {
    const spec = posix.relative(posix.dirname(entry), file);
    if (source === undefined)
      next.push("Preview dslyx add . --feature settings before using --write.");
    if (!info.hasImport)
      next.push(
        `In ${entry}, import { mount } from "${spec.startsWith(".") ? spec : "./" + spec}";`,
      );
    if (kit) next.push('Use import * as React from "react" if React is not already bound.');
    else
      next.push("Use the host React binding from the loader factory or an external React import.");
    next.push(
      `Inside apply, use ${info.binding ?? "mount"}(${info.ctx}, React, ${JSON.stringify(pkg.name)});`,
    );
  }
  if (unknown)
    next.push("Review dynamic or unsupported wiring manually before adding a registration.");
  if (storage === "demo")
    next.push("Demo only. Connect your own save adapter before relying on persistence.");
  const status = conflict
    ? "conflict"
    : issues.length
      ? "missing"
      : unknown
        ? "unknown"
        : settings.length
          ? "connected"
          : "ready";
  return {
    format,
    ...(template && { template }),
    entry,
    files,
    status,
    services,
    required,
    manifest: { required: plugin, injected },
    settings,
    sidebar,
    forms,
    storage,
    issues,
    diagnostics,
    next,
  };
}
