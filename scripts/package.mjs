import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  mkdirSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { release, tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { runWeb } from "./host.mjs";

const root = mkdtempSync(join(tmpdir(), "dslyx package "));
const node = (cwd, ...args) =>
  execFileSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 180000 });
const npm = (cwd, ...args) =>
  node(cwd, process.env.npm_execpath, ...args, "--ignore-scripts", "--no-audit", "--no-fund");
const cli = join(root, "node_modules/dslyx/bin/dslyx.mjs");
const plugin = join(root, "dsh-persistence");
const name = "dsh-persistence";
async function preview(entry = "") {
  const child = spawn(process.execPath, [cli, "dev", ...(entry ? [entry] : []), "--port", "0"], {
    cwd: root,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  try {
    const lines = createInterface({ input: child.stdout });
    const [line] = await Promise.race([
      once(lines, "line", { signal: AbortSignal.timeout(15000) }),
      exited.then(() => {
        throw Error("Playground exited");
      }),
    ]);
    const url = line.match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
    for (const file of ["shell.js", "preview.js"]) {
      const response = await fetch(url + file);
      assert.equal(response.status, 200);
      assert.ok((await response.text()).length > 10000);
    }
  } finally {
    child.kill();
    await exited;
  }
}

const definition = join(plugin, "dslyx/definition.mjs");
function checkHostLimit(max) {
  node(
    plugin,
    "--input-type=module",
    "-e",
    `
    import assert from "node:assert/strict";
    import { Config } from "./index.js";
    assert.equal(Config({}).limit.get(), 10);
    assert.equal(Config({limit: ${max}}).limit.get(), ${max});
    assert.throws(() => Config({limit: ${max + 1}}), /limit/);
    assert.throws(() => Config({limit: 1.5}), /limit/);
    assert.throws(() => Config({mode: 'unknown'}), /mode/);
    assert.throws(() => Config({note: 'x'.repeat(81)}), /note/);
    assert.throws(() => Config({enabled: "false"}), /enabled/);
  `,
  );
}

async function lifecycle(host, dir) {
  const original = readFileSync(definition, "utf8");
  for (const phase of ["save", "restart", "inherit", "restored", "remove"]) {
    console.log(host, phase);
    await runWeb(host, dir, {
      resume: phase !== "save",
      prepare: () => (phase === "save" ? [plugin] : []),
      async run({ page, button }) {
        await button("Account menu").click();
        await page.getByRole("menuitem", { name: /^Settings/ }).click();
        const dialog = page.getByRole("dialog", { name: "Settings" });
        const entry = dialog.getByText(name, { exact: true });
        await dialog.waitFor();
        if (phase === "remove") {
          assert.equal(await entry.count(), 0);
          return;
        }
        await entry.first().click();
        const panel = dialog.locator(".dslyx-page");
        const mode = panel.getByLabel("Mode", { exact: true });
        await panel.locator("select[id]:enabled").first().waitFor();
        if (phase === "save") {
          assert.equal(await mode.inputValue(), "auto");
          await mode.selectOption("manual");
        } else assert.equal(await mode.inputValue(), "manual");
        await panel.getByRole("tab", { name: "Advanced" }).click();
        const limit = panel.getByLabel("Limit", { exact: true });
        await panel.locator('input[type="number"]:enabled').waitFor();
        const note = panel.getByLabel("Note", { exact: true });
        if (phase === "save") await note.fill("Saved note");
        else assert.equal(await note.inputValue(), "Saved note");
        if (phase === "save") {
          assert.equal(await limit.inputValue(), "10");
          await limit.fill("101");
          assert.ok(await button("Apply").isDisabled());
          await panel.getByRole("tab", { name: "General" }).click();
          await panel.getByRole("button", { name: "Limit", exact: true }).click();
          assert.ok(await limit.evaluate((el) => el === document.activeElement));
          await limit.fill("42");
          await button("Apply").click();
          await button("Use inherited value · Limit").waitFor();
          await button("Apply").waitFor({ state: "detached" });
        } else if (phase === "restart") {
          assert.equal(await limit.inputValue(), "42");
          assert.equal(await limit.getAttribute("max"), "200");
          await limit.fill("201");
          assert.ok(await button("Apply").isDisabled());
          await limit.fill("200");
          assert.ok(await button("Apply").isEnabled());
          await button("Apply").click();
          await button("Apply").waitFor({ state: "detached" });
        } else if (phase === "inherit") {
          assert.equal(await limit.inputValue(), "200");
          await button("Use inherited value · Limit").click();
          assert.equal(await limit.inputValue(), "10");
          await button("Apply").click();
          await button("Use inherited value · Limit").waitFor({ state: "detached" });
        } else {
          assert.equal(await limit.inputValue(), "10");
          assert.equal(await button("Use inherited value · Limit").count(), 0);
        }
      },
    });
    if (phase === "save") {
      writeFileSync(definition, original.replace("max: 100", "max: 200"));
      npm(plugin, "run", "build");
      checkHostLimit(200);
    }
    if (phase === "restored") {
      const profile = join(dir, "dsh/profiles/web");
      const file = join(profile, "package.json");
      const pkg = JSON.parse(readFileSync(file));
      delete pkg.dependencies[name];
      pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((id) => id !== name);
      writeFileSync(file, JSON.stringify(pkg));
      unlinkSync(join(profile, "node_modules", name));
    }
  }
  writeFileSync(definition, original);
  npm(plugin, "run", "build");
}
try {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  const clean = !git("status", "--porcelain");
  const output = JSON.parse(npm(process.cwd(), "pack", "--pack-destination", root, "--json"));
  const pack = output.dslyx ?? output[0];
  assert.ok(!pack.files.some((f) => /^(tests|fixtures|scripts|artifacts|node_modules)\//.test(f.path)));
  const archive = readFileSync(join(root, pack.filename));
  assert.equal(archive.length, pack.size);
  assert.equal("sha512-" + createHash("sha512").update(archive).digest("base64"), pack.integrity);
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pack.version, manifest.version);
  console.log(pack.filename, pack.size, "bytes");
  writeFileSync(join(root, "package.json"), '{"private":true}');
  npm(root, "install", join(root, pack.filename));
  const bin = join(root, "node_modules/.bin/dslyx" + (process.platform === "win32" ? ".cmd" : ""));
  assert.ok(existsSync(bin));
  assert.match(
    node(root, process.env.npm_execpath, "exec", "--offline", "--", "dslyx", "--help"),
    /dslyx create/,
  );
  node(
    root,
    "--input-type=module",
    "-e",
    'for(const key of ["react","host","settings","i18n","pages","tsdown"])await import("dslyx/"+key)',
  );
  await preview();
  // Resolve declarations from the installed archive, outside the checkout.
  const reactTypes = JSON.parse(readFileSync("package.json")).devDependencies["@types/react"];
  npm(root, "install", "--save-dev", "@types/react@" + reactTypes);
  copyFileSync("tests/consumer.mts", join(root, "consumer.mts"));
  node(
    root,
    join(root, "node_modules/typescript/bin/tsc"),
    "--noEmit",
    "--strict",
    "--module",
    "NodeNext",
    "--target",
    "ES2023",
    "consumer.mts",
  );
  console.log("Installed declaration consumer passed");
  for (const layout of ["settings", "custom", "list"]) {
    const dir = layout === "settings" ? plugin : join(root, "dsh-" + layout);
    node(root, cli, "create", dir, "--template", layout);
    const plan = JSON.parse(node(root, cli, "add", dir, "--feature", "language", "--json"));
    assert.equal(plan.written, 0);
    assert.ok(!plan.blocked);
    const result = JSON.parse(node(root, cli, "check", dir, "--json"));
    assert.equal(result.errors + result.warnings, 0);
    npm(dir, "install");
    if (layout === "settings") {
      await preview(dir);
      npm(dir, "run", "typecheck");
      const path = definition;
      const original = readFileSync(path, "utf8");
      writeFileSync(path, original.replace('id: "limit"', 'id: "enabled"'));
      assert.throws(
        () => execFileSync(process.execPath, ["build.mjs"], { cwd: dir, stdio: "pipe" }),
        /duplicate id: enabled/,
      );
      assert.ok(!existsSync(join(dir, "lib/client.js")));
      writeFileSync(path, original.replace("default: 10", "default: 101"));
      assert.throws(
        () => execFileSync(process.execPath, ["build.mjs"], { cwd: dir, stdio: "pipe" }),
        /Invalid default for limit/,
      );
      assert.ok(!existsSync(join(dir, "lib/client.js")));
      writeFileSync(path, original);
      checkHostLimit(100);
    }
    npm(dir, "run", "build");
    assert.ok(readFileSync(join(dir, "lib/client.js"), "utf8").includes("__ModuleLoader__"));
  }
  console.log("Installed package, exports, preview, checker and 3 builds passed");
  const hostVersions = [];
  for (const [i, path] of process.argv.slice(2).entries()) {
    const host = resolve(path);
    const version = execFileSync(host, ["--version"], {
      cwd: root,
      env: { HOME: root, PATH: process.env.PATH },
      encoding: "utf8",
    }).trim();
    await lifecycle(host, join(root, "host" + i));
    hostVersions.push(version);
  }
  npm(root, "uninstall", "dslyx");
  assert.ok(!existsSync(cli) && !existsSync(bin));
  console.log("CLI removed");
  const mode = hostVersions.length ? "hosts" : "package";
  const target = resolve(
    "artifacts/release",
    pack.version,
    commit.slice(0, 12),
    [process.platform, process.arch, mode].join("-"),
  );
  console.log("Verified candidate:", target);
  mkdirSync(target, { recursive: true });
  copyFileSync(join(root, pack.filename), join(target, pack.filename));
  writeFileSync(
    join(target, "receipt.json"),
    JSON.stringify(
      {
        commit,
        clean,
        version: pack.version,
        filename: pack.filename,
        files: pack.files.map(({ path, size }) => ({ path, size })),
        integrity: pack.integrity,
        size: pack.size,
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        osRelease: release(),
        npm: node(root, process.env.npm_execpath, "--version").trim(),
        mode,
        hosts: hostVersions.length,
        hostVersions,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
