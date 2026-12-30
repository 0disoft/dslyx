import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { snapshot } from "./compat-artifact.mjs";
import { loadWithProbe } from "./compat-probe.mjs";
import { browserEngine } from "../playground/browser.mjs";

const stop = new AbortController();
for (const event of ["disconnect", "SIGINT", "SIGTERM"]) process.once(event, () => stop.abort());
const children = new Set();
function kill() {
  for (const proc of children) {
    if (proc.pid)
      try {
        process.kill(-proc.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
  }
}
stop.signal.addEventListener("abort", kill);

async function run({ dir, binary, version, analysis, timeout }) {
  let root;
  try {
    root = mkdtempSync(join(tmpdir(), "dslyx-compat-"));
  } catch (error) {
    return {
      status: "unverified",
      stage: "profile",
      reason: "profile-create-failed",
      errorCode: error.code,
      browser: null,
      steps: [],
    };
  }
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    DSH_HOME: join(root, "dsh"),
    TMPDIR: root,
    LANG: "en_US.UTF-8",
  };
  process.env.TMPDIR = root;
  const timer = setTimeout(() => stop.abort(), timeout);
  const report = { status: "unverified", stage: "version", browser: null, steps: [] };
  let browser, host;
  let timerPending = false;
  async function start(args) {
    stop.signal.throwIfAborted();
    const child = spawn(binary, args, {
      env,
      cwd: root,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.add(child);
    child.once("close", () => children.delete(child));
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (data) => {
        output = (output + data).slice(-65536);
        if (args[0] === "web" && args.includes("--port") &&
            output.includes("hmr (@deepseek-ai/dsh-hmr): pending (waiting for service: timer)"))
          timerPending = true;
      });
    const done = once(child, "close").then(
      ([code]) => code === 0,
      () => false,
    );
    try {
      await once(child, "spawn");
    } catch (error) {
      if (!stop.signal.aborted) report.errorCode = error.code;
      throw Error("host-spawn-failed");
    }
    return { child, done, output: () => output };
  }
  function hostFailure(child, reason) {
    stop.signal.throwIfAborted();
    if (child.signalCode) report.signal = child.signalCode;
    else if (child.exitCode !== null) report.exitCode = child.exitCode;
    throw Error(reason);
  }
  async function wait(test) {
    for (let i = 0; i < 100; i++) {
      stop.signal.throwIfAborted();
      if (host && (host.child.exitCode !== null || host.child.signalCode))
        hostFailure(host.child, "host-exited");
      const value = await test();
      if (value) return value;
      await sleep(100, undefined, { signal: stop.signal });
    }
    throw Error("not-observed");
  }
  function step(stage) {
    report.steps.push(report.stage);
    report.stage = stage;
  }
  try {
    const check = await start(["--version"]);
    if (!(await check.done)) hostFailure(check.child, "host-version-failed");
    if (check.output().trim() !== version) throw Error("host-version-mismatch");
    step("profile");
    const init = await start(["web", "--dump-config"]);
    if (!(await init.done)) hostFailure(init.child, "profile-init");
    mkdirSync(join(root, ".config"), { recursive: true });
    mkdirSync(join(root, "Documents"), { recursive: true });
    writeFileSync(join(root, ".config/user-dirs.dirs"), 'XDG_DOCUMENTS_DIR="$HOME/Documents"\n');
    const profile = join(env.DSH_HOME, "profiles/web");
    const file = join(profile, "package.json"),
      manifest = JSON.parse(readFileSync(file, "utf8"));
    const name = analysis.name;
    if (
      typeof name !== "string" ||
      !/^(@[a-z0-9_-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(name) ||
      Object.hasOwn(manifest.dependencies, name)
    )
      throw Error("unsupported-package");
    const target = join(root, "plugin");
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const artifact = snapshot(dir, pkg, target);
    if (analysis.artifact.sha256 !== artifact.sha256) throw Error("build-changed");
    const dependency = "@deepseek-ai/schemastery";
    if (pkg.dependencies?.[dependency]) {
      const installed = createRequire(import.meta.url).resolve(dependency + "/package.json");
      if (JSON.parse(readFileSync(installed, "utf8")).version !== pkg.dependencies[dependency])
        throw Error("unsupported-package");
      const modules = join(target, "node_modules");
      mkdirSync(join(modules, "@deepseek-ai"), { recursive: true });
      symlinkSync(dirname(installed), join(modules, dependency), "dir");
    }
    const client = join(target, artifact.client);
    const source = readFileSync(client, "utf8");
    const marker = "window.__ModuleLoader__.load(";
    if (source.split(marker).length !== 2) throw Error("unsupported-loader");
    writeFileSync(
      client,
      source.replace(marker, () => "(" + loadWithProbe.toString() + ")("),
    );
    const modules = join(profile, "node_modules");
    mkdirSync(join(modules, name, ".."), { recursive: true });
    symlinkSync(target, join(modules, name), "dir");
    manifest.dependencies[name] = "link:" + target;
    manifest.dsh.profile.bundles.push(name);
    writeFileSync(file, JSON.stringify(manifest));
    step("startup");
    const socket = createServer();
    socket.listen(0, "127.0.0.1");
    await once(socket, "listening");
    const address = socket.address();
    if (!address || typeof address === "string") throw Error("profile-init");
    const port = address.port;
    socket.close();
    host = await start(["web", "--port", String(port), "--no-open"]);
    const url = await wait(() => host.output().match(/http:\/\/127\.0\.0\.1:\d+\/\?\S+/)?.[0]);
    step("browser");
    let engine;
    try {
      engine = browserEngine();
    } catch {
      throw Error("browser-required");
    }
    browser = await engine.launch({
      channel: "chrome",
      env,
      timeout: Math.min(15000, timeout),
    });
    stop.signal.throwIfAborted();
    const close = () => browser.close().catch(() => {});
    stop.signal.addEventListener("abort", close, { once: true });
    report.browser = browser.version();
    const page = await browser.newPage({ locale: "en-US" });
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on("pageerror", () => errors.push(report.stage));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Continue").click();
    await page.getByText("Get started", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    const expected = analysis.slots.map(({ slot, id }) => ({ slot, id }));
    const registrations = (generation) =>
      wait(async () => {
        const observed = await page.evaluate(
          ({ expected, generation }) => {
            const log = window.__dslyxCompat;
            if (!log || log.loads < generation) return;
            const rows = expected.map(({ slot, id }) => {
              const items = log.items.filter(
                (item) => item.generation === generation && item.slot === slot && item.id === id,
              );
              const item = items[0];
              return {
                slot,
                id,
                index: item?.index,
                count: item?.count() ?? 0,
                attempts: items.length,
              };
            });
            return rows;
          },
          { expected, generation },
        );
        if (!observed) return;
        if (generation === 1) report.slots = observed;
        return observed.every((r) => r.count > 0) ? observed : null;
      });
    step("register");
    report.slots = await registrations(1);
    if (report.slots.some((r) => r.count !== 1 || r.attempts !== 1))
      throw Error("duplicate-registration");
    step("display");
    const visible = async (row) => {
      const selector = '[data-dslyx-observe="' + row.index + '"]';
      await page.locator(selector).locator(":scope > *:visible").first().waitFor();
      row.visible = true;
    };
    for (const row of report.slots.filter((r) => r.slot === "conversation.input.right"))
      await visible(row);
    for (const row of report.slots.filter((r) => r.slot === "sidebar.panellist")) {
      await visible(row);
      await page
        .locator('[data-dslyx-observe="' + row.index + '"] > *')
        .first()
        .click();
      const main = report.slots.find((r) => r.id === row.id && r.slot === "main");
      if (main) await visible(main);
    }
    for (const row of report.slots.filter((r) => r.slot === "main" && !r.visible))
      await visible(row);
    const settings = report.slots.filter((r) => r.slot === "settings.section");
    if (settings.length) {
      await button("Account menu").click();
      await page.getByRole("menuitem", { name: /^Settings/ }).click();
      const dialog = page.getByRole("dialog", { name: "Settings" });
      for (const row of settings) {
        const label = await page.evaluate(
          (index) => window.__dslyxCompat.items[index].label(),
          row.index,
        );
        if (typeof label !== "string" || !label) throw Error("unsupported-label");
        await dialog.getByText(label, { exact: true }).first().click();
        await visible(row);
      }
    }
    step("dispose");
    const patch = join(profile, "cordis.patch.yml"),
      original = readFileSync(patch);
    writeFileSync(patch, "- id: " + JSON.stringify(name) + "\n  disabled: true\n");
    const remaining = await wait(() =>
      page.evaluate(() => {
        const log = window.__dslyxCompat;
        if (log?.disposals !== 1 || document.querySelector("[data-dslyx-observe]")) return;
        const counts = log.items.map((item) => item.count());
        if (counts.every((count) => count === 0)) return counts;
      }),
    );
    if (
      (await page.evaluate(() => window.__dslyxCompat.errors.length)) ||
      errors.includes("dispose")
    )
      throw Error("dispose-failed");
    for (const row of report.slots) row.afterDispose = remaining[row.index];
    step("reregister");
    writeFileSync(patch, original);
    const again = await registrations(2);
    report.slots.forEach((row, index) => {
      row.afterReregister = again[index].count;
    });
    if (again.some((r) => r.count !== 1 || r.attempts !== 1)) throw Error("duplicate-registration");
    if (errors.length) {
      report.stage = errors[0];
      throw Error("browser-error");
    }
    step("complete");
    report.status = "passed";
  } catch (error) {
    const known = [
      "browser-required",
      "not-observed",
      "host-exited",
      "build-changed",
      "host-spawn-failed",
      "host-version-failed",
      "host-version-mismatch",
      "profile-init",
      "unsupported-package",
      "unsupported-loader",
      "unsupported-label",
      "duplicate-registration",
      "dispose-failed",
      "browser-error",
    ];
    report.reason =
      stop.signal.aborted || error.name === "TimeoutError"
        ? "timeout"
        : known.includes(error.message)
          ? error.message
          : error.code === "MODULE_NOT_FOUND"
            ? "browser-required"
            : "execution-error";
    // A stalled patch reload is inconclusive if the host itself reported blocked HMR.
    if (timerPending && report.reason === "not-observed" &&
        (report.stage === "dispose" || report.stage === "reregister")) {
      report.reason = "host-missing-timer";
    } else if (
      !stop.signal.aborted &&
      ["register", "display", "dispose", "reregister"].includes(report.stage) &&
      !["host-exited", "unsupported-label", "execution-error"].includes(report.reason)
    )
      report.status = "failed";
  } finally {
    clearTimeout(timer);
    kill();
    await browser?.close().catch(() => {});
    await Promise.all(
      [...children].map((p) =>
        p.pid && p.exitCode === null && !p.signalCode ? once(p, "close") : null,
      ),
    );
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      report.cleanupErrorCode = error.code ?? "UNKNOWN";
      if (report.status === "passed") {
        report.status = "unverified";
        report.stage = "cleanup";
        report.reason = "profile-cleanup-failed";
      }
    }
  }
  return report;
}
process.once("message", async (input) => {
  if (
    !input ||
    typeof input !== "object" ||
    !(
      "dir" in input &&
      "binary" in input &&
      "version" in input &&
      "analysis" in input &&
      "timeout" in input
    )
  )
    return;
  const report = await run(input);
  if (process.connected)
    process.send(report, () => {
      if (process.connected) process.disconnect();
    });
});
