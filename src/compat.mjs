import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import { wiring } from "./doctor.mjs";
import { safePath } from "./scaffold.mjs";

const slots = ["settings.section", "sidebar.panellist", "main", "conversation.input.right"];
const services = ["slots", "locale", "configForms"];
// Only contracts exercised by the pinned web profiles belong here.
export const contracts = new Map(
  ["0.4.0-alpha.1", "0.4.0-rc.1"].map((v) => [v, { slots, services }]),
);
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });

function binaryVersion(path) {
  try {
    const executable = realpathSync(path);
    const root = dirname(dirname(executable));
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    if (
      pkg.name === "@deepseek-ai/dsh" &&
      pkg.bin?.dsh &&
      resolve(root, pkg.bin.dsh) === executable
    )
      return pkg.version;
  } catch {}
  return null;
}

// Hash precisely the regular files staged for the probe, never the checkout or node_modules.
export function snapshot(dir, pkg, destination = undefined) {
  const paths = new Set(["package.json"]);
  const client = pkg.exports?.["./client"];
  function entry(value) {
    if (
      typeof value !== "string" ||
      !/^\.\/[\w./-]+$/.test(value) ||
      value
        .split("/")
        .slice(1)
        .some((p) => !p || p.startsWith(".") || p === "node_modules")
    )
      throw Error("unsupported-entry");
    paths.add(value.slice(2));
  }
  entry(client);
  entry(pkg.exports?.["."]);
  entry(pkg.dsh?.bundle?.patch);
  function include(file) {
    const path = safePath(dir, file);
    const meta = stat(path);
    if (!meta) return;
    if (meta.isDirectory()) {
      for (const part of readdirSync(path))
        if (!part.startsWith(".") && part !== "node_modules") include(file + "/" + part);
    } else paths.add(file);
  }
  for (const file of ["lib", "dist", "locale", "icon.svg"]) include(file);
  const hash = createHash("sha256");
  for (const file of [...paths].sort()) {
    const path = safePath(dir, file);
    if (!stat(path)?.isFile()) throw Error("missing-or-unsafe-build");
    const bytes = readFileSync(path);
    hash.update(JSON.stringify([file, bytes.length])).update(bytes);
    if (destination) {
      const target = join(destination, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes, { flag: "wx" });
    }
  }
  return { sha256: hash.digest("hex"), client: client.slice(2) };
}

export function analyze(dir) {
  const { entry, info, pkg, template } = wiring(dir);
  const rows = info?.registrations ?? [];
  const declared = info?.services ?? null;
  const required = new Set(info?.directServices);
  if (rows.length) required.add("slots");
  if (info?.settings.some((s) => s.file)) required.add("locale");
  if ((template && "kind" in template && template.kind === "persistent") || info?.forms.length)
    required.add("configForms");
  const issues = [];
  const seen = new Set();
  for (const { slot, id } of rows) {
    const key = JSON.stringify([slot, id]);
    if (seen.has(key)) issues.push({ code: "duplicate-registration", slot, id });
    seen.add(key);
  }
  if (declared)
    for (const service of required)
      if (!declared.includes(service)) issues.push({ code: "missing-service", service });
  if (
    rows.some((r) => r.slot === "settings.section") &&
    (!Array.isArray(pkg.dsh?.client?.inject) ||
      !pkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-settings"))
  )
    issues.push({ code: "missing-service", service: "@deepseek-ai/dsh-client-ui-settings" });
  let artifact = null,
    buildIssue = null;
  try {
    artifact = snapshot(dir, pkg);
  } catch (error) {
    buildIssue = error.code ?? error.message;
  }
  return {
    name: pkg.name,
    entry,
    artifact,
    buildIssue,
    slots: rows,
    declared,
    required: [...required],
    uncertain: !info?.ctx || info.uncertain || !declared || !rows.length,
    issues,
  };
}

function run(input) {
  return new Promise((done) => {
    const child = fork(new URL("./compat-worker.mjs", import.meta.url), [], {
      execArgv: [],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      detached: true,
    });
    let result;
    child.on("message", (message) => {
      result = message;
    });
    child.on("error", () =>
      done({ status: "unverified", stage: "worker", reason: "worker-unavailable" }),
    );
    child.on("close", () =>
      done(result ?? { status: "unverified", stage: "worker", reason: "worker-exited" }),
    );
    child.send(input);
  });
}

export async function compat(
  directory,
  { host = [], run: execute = false, "trust-build": trust = false, timeout = "60000" } = {},
) {
  if (execute !== trust || (execute && !host.length))
    throw Error(
      "Execution requires --host <executable> --run --trust-build. Only run trusted hosts and builds.",
    );
  if (!/^\d+$/.test(timeout) || +timeout < 100 || +timeout > 600000)
    throw Error("Use --timeout 100..600000 (milliseconds per host).");
  const dir = resolve(directory);
  const analysis = analyze(dir);
  const targets = host.length
    ? host.map((h) => ({ binary: resolve(h), version: binaryVersion(resolve(h)) }))
    : [...contracts.keys()].map((version) => ({ version, binary: null }));
  const cells = [];
  for (const { binary, version } of targets) {
    const contract = contracts.get(version);
    const unknownServices = (analysis.declared ?? []).filter(
      (service) => !contract?.services.includes(service),
    );
    const unknownSlots = analysis.slots
      .filter((row) => !contract?.slots.includes(row.slot))
      .map((r) => r.slot);
    const inference = !contract
      ? "unverified"
      : analysis.issues.length
        ? "failed"
        : analysis.uncertain || unknownServices.length || unknownSlots.length
          ? "unverified"
          : "matched";
    const reason = !contract
      ? "unsupported-host"
      : !execute
        ? "static-only"
        : analysis.issues.length
          ? "static-conflict"
          : !analysis.artifact
            ? "build-required"
            : !analysis.slots.length
              ? "no-static-slots"
              : unknownSlots.length
                ? "unsupported-slot"
                : process.platform === "win32"
                  ? "unsupported-platform"
                  : null;
    const evidence = reason
      ? { status: "unverified", stage: "preflight", reason }
      : await run({ dir, binary, version, analysis, timeout: +timeout });
    cells.push({
      host: binary,
      version,
      inference,
      unknownServices,
      unknownSlots,
      browser: null,
      storage: "unverified",
      ...evidence,
    });
  }
  return { platform: process.platform + "-" + process.arch, analysis, cells };
}

// Keep per-host evidence separate: a matched contract is not a browser observation.
export function surfaceObservations(cells, slot, id) {
  return cells.map((cell) => {
    const row = cell.slots?.find((r) => r.slot === slot && r.id === id);
    const conflict = row && (row.count > 1 || row.attempts > 1 || row.afterReregister > 1);
    const complete =
      cell.status === "passed" &&
      row?.count === 1 &&
      row.attempts === 1 &&
      row.visible === true &&
      row.afterDispose === 0 &&
      row.afterReregister === 1;
    return {
      host: cell.host,
      version: cell.version,
      status: conflict ? "fail" : complete ? "pass" : "unknown",
      reason: cell.reason ?? null,
      observation: row ?? null,
    };
  });
}
