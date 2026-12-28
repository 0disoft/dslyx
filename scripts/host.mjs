import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, cpSync, symlinkSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

async function until(read, label) {
  for (let i = 0; i < 150; i++) {
    const value = read();
    if (value) return value;
    await sleep(200);
  }
  throw Error("Timeout: " + label);
}

export async function runWeb(cli, dir, scenario) {
  if (!scenario.resume) mkdirSync(dir);
  const trace = join(dir, "trace");
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    DSH_HOME: join(dir, "dsh"),
    DSLYX_TRACE: trace,
    LANG: "en_US.UTF-8",
  };
  const opts = { cwd: dir, env };
  if (!scenario.resume) execFileSync(cli, ["web", "--dump-config"], { ...opts, stdio: "ignore" });
  const profile = join(env.DSH_HOME, "profiles/web");
  const file = join(profile, "package.json");
  const manifest = JSON.parse(readFileSync(file));
  const modules = join(profile, "node_modules");
  mkdirSync(modules, { recursive: true });
  const fixtures = await scenario.prepare(dir, profile);
  const names = fixtures.map((path) => {
    const { name } = JSON.parse(readFileSync(join(path, "package.json")));
    symlinkSync(path, join(modules, name), "dir");
    manifest.dependencies[name] = "link:" + path;
    manifest.dsh.profile.bundles.push(name);
    return name;
  });
  writeFileSync(file, JSON.stringify(manifest));
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  socket.close();
  const proc = spawn(cli, ["web", "--port", String(port), "--no-open"], opts);
  const exited = once(proc, "exit");
  let log = "";
  for (const pipe of [proc.stdout, proc.stderr])
    pipe.on("data", (data) => {
      log += data;
    });
  let browser;
  try {
    const url = await until(() => {
      if (proc.exitCode !== null) throw Error("Host exited " + proc.exitCode);
      return log.match(/http:\/\/127\.0\.0\.1:\d+\/\?\S+/)?.[0];
    }, "startup");
    browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({ locale: "en-US" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    await scenario.observe?.(page);
    page.on("console", (msg) => {
      if (["error", "warning"].includes(msg.type()))
        console.log(
          msg
            .text()
            .replace(/http\S+/g, "[url]")
            .slice(0, 200),
        );
    });
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 180)));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const button = (name) => page.getByRole("button", { name, exact: true });
    if (!scenario.resume) await button("Continue").click();
    await page.getByText("Get started", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    const result = await scenario.run({ page, button, profile, names, trace, errors });
    assert.deepEqual(errors, []);
    return { ...result, chrome: browser.version() };
  } catch (error) {
    console.error(
      log.replace(/http\S+/g, "[url]").slice(-1200),
      existsSync(trace) && readFileSync(trace, "utf8"),
    );
    throw error;
  } finally {
    await browser?.close().catch(() => {});
    proc.kill("SIGTERM");
    const timer = setTimeout(() => proc.kill("SIGKILL"), 8000);
    await exited;
    clearTimeout(timer);
  }
}

export async function exercise(cli, dir, generated) {
  const events = [];
  const snapshots = [];
  return runWeb(cli, dir, {
    prepare(dir) {
      const fixtures = [generated];
      for (const kind of ["settings", "host"]) {
        const dest = join(dir, kind);
        cpSync(resolve("fixtures", kind), dest, { recursive: true });
        fixtures.push(dest);
      }
      const client = join(dir, "settings/client.js");
      const probe = readFileSync(join(dir, "settings/probe.js"), "utf8");
      writeFileSync(
        client,
        readFileSync(client, "utf8").replace("// @baseline-probe", probe + "\nprobe(ctx, require);"),
      );
      return fixtures;
    },
    async observe(page) {
      await page.exposeFunction("dslyxRecord", (e) => (e.type === "slots" ? snapshots : events).push(e));
      await page.addInitScript(() =>
        addEventListener("dslyx-check", (e) => window.dslyxRecord(e.detail)),
      );
    },
    async run({ page, button, profile, names, trace, errors }) {
      const entry = page.getByText("dsh-fixture", { exact: true });
      await entry.waitFor();
      await entry.click();
      const heading = page.getByRole("heading", { name: "dsh-fixture", exact: true });
      await heading.waitFor();
      await button("Account menu").click();
      await page.getByText("Settings", { exact: true }).first().click();
      await page.getByText("DSLYX", { exact: true }).click();
      const ui = page.getByRole("region", { name: "DSLYX baseline" });
      await ui.getByRole("checkbox").check();
      await ui.getByRole("combobox").selectOption("ko");
      await ui.getByText("상세").click();
      await ui.getByText("미리보기 ✓").waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event("dslyx-inspect")));
      await until(() => {
        assert.deepEqual(errors, []);
        return snapshots.length;
      }, "slot inspection");
      assert.equal(snapshots[0].current, true);
      const patch = join(profile, "cordis.patch.yml");
      const original = readFileSync(patch);
      writeFileSync(patch, names.map((id) => "- id: " + id + "\n  disabled: true\n").join(""));
      await until(() => events.some((e) => e.type === "dispose"), "client cleanup");
      await ui.waitFor({ state: "detached" });
      await page.getByText("dsh-fixture", { exact: true }).first().waitFor({ state: "detached" });
      assert.equal(readFileSync(trace, "utf8"), "load\ndispose\n");
      writeFileSync(patch, original);
      await until(() => events.length === 3, "client remount");
      await page.getByText("DSLYX", { exact: true }).waitFor();
      await page.getByText("dsh-fixture", { exact: true }).first().waitFor({ state: "attached" });
      assert.deepEqual(events[0], events[2]);
      assert.ok(Object.values(events[0].modules).every(Boolean));
      assert.ok(Object.values(events[0].api).every(Boolean));
      assert.deepEqual(
        events.map((e) => e.type),
        ["load", "dispose", "load"],
      );
      assert.equal(readFileSync(trace, "utf8"), "load\ndispose\nload\n");
      return { ...events[0], slots: snapshots[0], cycle: events.map((e) => e.type) };
    },
  });
}
