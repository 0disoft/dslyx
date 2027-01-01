import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { beginReceipt, verifyCandidate, integrity } from "./candidate.mjs";
import { once } from "node:events";
import {
  symlinkSync,
  mkdirSync,
  copyFileSync,
  cpSync,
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
function verifySchemaRollback(dir) {
  const clone = join(root, "schema-candidate");
  cpSync(dir, clone, { recursive: true, filter: (path) => !path.endsWith("node_modules") });
  const files = ["dslyx/definition.mjs", "package.json", "package-lock.json"];
  const [definition, manifest, lock] = files.map((file) => join(clone, file));
  writeFileSync(definition, readFileSync(definition, "utf8").replace("max: 100", "max: 20"));
  for (const path of [manifest, lock]) {
    const data = JSON.parse(readFileSync(path, "utf8"));
    data.version = "0.2.0";
    if (data.packages) data.packages[""].version = data.version;
    writeFileSync(path, JSON.stringify(data));
  }
  assert.throws(
    () => node(root, cli, "schema", "diff", dir, clone, "--json"),
    (error) => error.status === 1 && JSON.parse(error.stdout).changes[0].code === "range-narrowed",
  );
  for (const file of files) copyFileSync(join(dir, file), join(clone, file));
  npm(clone, "ci");
  npm(clone, "run", "typecheck");
  npm(clone, "run", "build");
  for (const file of files)
    assert.deepEqual(readFileSync(join(clone, file)), readFileSync(join(dir, file)));
  const restored = JSON.parse(node(root, cli, "schema", "diff", dir, clone, "--json"));
  assert.equal(restored.status, "unchanged");
  console.log("Schema narrowing and three-file rollback passed");
}

async function preview(entry = "", fields = false) {
  const child = spawn(process.execPath, [cli, "dev", ...(entry ? [entry] : []), ...(fields ? ["--experimental-fields"] : []), "--port", "0"], {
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
    if (fields) {
      const model = await (await fetch(url + "fields.json")).json();
      assert.equal(model.groups[0].items[0].field.id, "enabled");
    }
    for (const file of fields ? ["fields.js"] : ["shell.js", "preview.js"]) {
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

const previous = process.env.DSLYX_PREVIOUS;
const legacy = join(root, "previous", name);
const previousIntegrity =
  "sha512-g/7MUjjAgb61WVx+Rr1iNOueNyYjyEdnzptFZ4seXw1UtADPAigeZH6B7/pndwtlBQy+k4JffjgKN3/0L3DN5w==";
function prepareLegacy() {
  const dir = join(root, "previous");
  mkdirSync(dir);
  assert.equal(integrity(readFileSync(previous)), previousIntegrity);
  writeFileSync(join(dir, "package.json"), '{"private":true}');
  npm(dir, "install", resolve(previous));
  node(
    dir,
    join(dir, "node_modules/dslyx/bin/dslyx.mjs"),
    "create",
    legacy,
    "--template",
    "settings",
  );
  npm(legacy, "install");
  npm(legacy, "run", "build");
  const plan = JSON.parse(node(root, cli, "update", legacy, "--write", "--json"));
  assert.equal(plan.written, 0);
  assert.ok(plan.changes.some((row) => row.status === "untracked"));
}

async function openAdvanced(page, fresh = false) {
  if (fresh) {
    await page.getByText("Get started", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
  }
  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Settings/ }).click();
  await page
    .getByRole("dialog", { name: "Settings" })
    .getByText(name, { exact: true })
    .first()
    .click();
  const panel = page.locator(".dslyx-page");
  await panel.getByRole("tab", { name: "Advanced" }).click();
  await panel.getByRole("spinbutton", { name: "Limit", exact: true, disabled: false }).waitFor();
  return panel;
}

async function upgrade(host, dir) {
  console.log(host, "RC3 → candidate");
  await runWeb(host, dir, {
    prepare: () => [legacy],
    async run({ page }) {
      const panel = await openAdvanced(page);
      const input = panel.getByLabel("Limit", { exact: true });
      assert.equal(await input.inputValue(), "10");
      await input.fill("37");
      await panel.getByRole("button", { name: "Apply", exact: true }).click();
      await panel
        .getByRole("button", { name: "Apply", exact: true })
        .waitFor({ state: "detached" });
    },
  });
  const profile = join(dir, "dsh/profiles/web");
  const file = join(profile, "package.json");
  const meta = JSON.parse(readFileSync(file, "utf8"));
  meta.dependencies[name] = "link:" + plugin;
  const path = join(profile, "node_modules", name);
  unlinkSync(path);
  symlinkSync(plugin, path, "dir");
  writeFileSync(file, JSON.stringify(meta));
  await runWeb(host, dir, {
    resume: true,
    prepare: () => [],
    async run({ page }) {
      const panel = await openAdvanced(page);
      assert.equal(await panel.getByLabel("Limit", { exact: true }).inputValue(), "37");
      assert.equal(await panel.getByLabel("Note", { exact: true }).inputValue(), "");
    },
  });
}

async function lifecycle(host, dir) {
  if (previous) await upgrade(host, dir + "-upgrade");
  const initial = readFileSync(definition, "utf8");
  const rows = ["A", "B"].map((row) => ({
    id: "screen-" + row,
    type: "number",
    integer: true,
    min: 1,
    max: 80,
    label: "Rule " + row,
    default: 10,
    binding: { key: "limit", row, path: ["rulesById", row, "limit"] },
  }));
  const repeat = {
    id: "rules",
    label: "Rules",
    repeat: { rows: "entries", order: "entryOrder" },
    items: [
      {
        id: "weight",
        label: "Weight",
        type: "number",
        binding: { key: "weight", path: ["weight"] },
        min: 1,
        max: 99,
        default: 10,
      },
    ],
  };
  const original = initial
    .replace("]);", " " + JSON.stringify(repeat) + "]);")
    .replace('{ id: "note",', rows.map((f) => JSON.stringify(f) + ",").join("") + '{ id: "note",');
  assert.notEqual(initial, original);
  writeFileSync(definition, original);
  npm(plugin, "run", "build");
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
        if (phase !== "save") {
          const tab = (name) => panel.getByRole("tab", { name, exact: true }).click();
          await tab("Rules");
          const inputs = panel.getByRole("spinbutton", { name: /^Weight/ });
          const apply = async () => {
            await button("Apply").click();
            await button("Apply").waitFor({ state: "detached" });
          };
          if (phase === "restart") {
            await button("Add row").click();
            await inputs.nth(0).fill("12");
            await button("Add row").click();
            await inputs.nth(1).fill("34");
            await panel
              .getByRole("button", { name: /^Move up/ })
              .nth(1)
              .click();
            assert.equal(await inputs.first().inputValue(), "34");
            await apply();
          } else if (phase === "inherit") {
            assert.equal(await inputs.nth(0).inputValue(), "34");
            assert.equal(await inputs.nth(1).inputValue(), "12");
            await panel
              .getByRole("button", { name: /^Use inherited value · Weight ·/ })
              .first()
              .click();
            await apply();
            assert.equal(await inputs.first().inputValue(), "10");
            assert.equal(await inputs.nth(1).inputValue(), "12");
            await panel
              .getByRole("button", { name: /^Remove ·/ })
              .first()
              .click();
            await apply();
          } else {
            assert.equal(await inputs.first().inputValue(), "12");
            assert.equal(await inputs.count(), 1);
            console.log("Row insert, reorder, remove and restart passed");
          }
          await tab("General");
        }
        const mode = panel.getByLabel("Mode", { exact: true });
        await panel.locator("select[id]:enabled").first().waitFor();
        if (phase === "save") {
          assert.equal(await mode.inputValue(), "auto");
          await mode.selectOption("manual");
        } else assert.equal(await mode.inputValue(), "manual");
        await panel.getByRole("tab", { name: "Advanced" }).click();
        const limit = panel.getByLabel("Limit", { exact: true });
        await panel
          .getByRole("spinbutton", { name: "Limit", exact: true, disabled: false })
          .waitFor();
        const rowA = panel.getByLabel("Rule A", { exact: true });
        const rowB = panel.getByLabel("Rule B", { exact: true });
        assert.equal(await rowA.inputValue(), ["save", "restored"].includes(phase) ? "10" : "35");
        assert.equal(await rowB.inputValue(), phase === "save" ? "10" : "46");
        if (phase === "save") {
          await rowA.fill("81");
          assert.ok(await button("Apply").isDisabled());
          await rowA.fill("35");
          await rowB.fill("46");
        }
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
          const other = await page.context().newPage();
          other.setDefaultTimeout(8000);
          await other.goto(page.url(), { waitUntil: "domcontentloaded" });
          const peer = await openAdvanced(other, true);
          await peer.getByLabel("Limit", { exact: true }).fill("24");
          await peer.getByRole("button", { name: "Apply", exact: true }).click();
          await peer
            .getByRole("button", { name: "Apply", exact: true })
            .waitFor({ state: "detached" });
          await button("Keep draft on current version").waitFor();
          assert.equal(await limit.inputValue(), "42");
          assert.equal(await note.inputValue(), "Saved note");
          const confirm = button("Keep draft on current version");
          assert.equal(await confirm.isDisabled(), true);
          await panel.getByRole("radio", { name: "Keep draft · Limit", exact: true }).check();
          assert.equal(await confirm.isEnabled(), true);
          await confirm.click();
          assert.equal(await peer.getByLabel("Limit", { exact: true }).inputValue(), "24");
          await other.close();
          await button("Apply").click();
          await button("Use inherited value · Limit").waitFor();
          await button("Apply").waitFor({ state: "detached" });
          for (const value of ["24", "42"]) {
            await button("Restore · Limit").click();
            assert.equal(await limit.inputValue(), value);
            assert.equal(await note.inputValue(), "Saved note");
            await button("Apply").click();
            await button("Apply").waitFor({ state: "detached" });
          }
          await page.reload({ waitUntil: "domcontentloaded" });
          const reloaded = await openAdvanced(page, true);
          assert.equal(await button("Restore · Limit").count(), 0);
          assert.equal(await reloaded.getByLabel("Limit", { exact: true }).inputValue(), "42");
          assert.equal(
            await reloaded.getByLabel("Note", { exact: true }).inputValue(),
            "Saved note",
          );
          console.log("Concurrent draft retained, rebased and reloaded");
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
          await button("Use inherited value · Rule A").click();
          assert.equal(await rowA.inputValue(), "10");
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
  writeFileSync(definition, initial);
  npm(plugin, "run", "build");
}
try {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  const clean = !git("status", "--porcelain");
  const frozen = process.env.DSLYX_CANDIDATE;
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const mode = process.argv.length > 2 ? "hosts" : "package";
  const target = resolve(
    "artifacts/release",
    manifest.version,
    commit.slice(0, 12),
    [process.platform, process.arch, mode].join("-"),
  );
  const receipt = beginReceipt(target);
  let pack;
  if (frozen) {
    pack = verifyCandidate(frozen, commit, process.env.DSLYX_INTEGRITY);
    copyFileSync(join(frozen, pack.filename), join(root, pack.filename));
  } else {
    const output = JSON.parse(npm(process.cwd(), "pack", "--pack-destination", root, "--json"));
    pack = output.dslyx ?? output[0];
  }
  assert.ok(
    !pack.files.some((f) => /^(tests|fixtures|scripts|artifacts|node_modules)\//.test(f.path)),
  );
  const archive = readFileSync(join(root, pack.filename));
  assert.equal(archive.length, pack.size);
  assert.equal(integrity(archive), pack.integrity);
  assert.equal(pack.version, manifest.version);
  console.log(pack.filename, pack.size, "bytes");
  writeFileSync(join(root, "package.json"), '{"private":true}');
  npm(root, "install", join(root, pack.filename));
  const installed = JSON.parse(readFileSync(join(root, "node_modules/dslyx/package.json"), "utf8"));
  for (const key of ["name", "version", "private", "license", "exports", "bin"])
    assert.deepEqual(installed[key], manifest[key]);
  for (const file of ["LICENSE", "CHANGELOG.md", "NOTICE.md", "docs/release.ko.md"])
    assert.ok(existsSync(join(root, "node_modules/dslyx", file)));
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
    'for(const key of ["react","host","settings","i18n","pages","tsdown","generate","integer"])await import("dslyx/"+key)',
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
  const replayFile = join(root, "node_modules/dslyx/docs/replay/08-move-edit.json");
  const replay = JSON.parse(node(root, cli, "replay", replayFile, "--json"));
  assert.equal(replay.status, "passed");
  assert.deepEqual(replay.orders.rules, ["r2", "r1"]);
  assert.equal(replay.operations, 5);
  for (const layout of ["settings", "custom", "list"]) {
    const dir = layout === "settings" ? plugin : join(root, "dsh-" + layout);
    node(root, cli, "create", dir, "--template", layout);
    const inspected = JSON.parse(node(root, cli, "inspect", dir, "--json"));
    assert.equal(inspected.entry, "client.mjs");
    assert.deepEqual(inspected.registrations.map(({ slot }) => slot), ["settings.section"]);
    const matrix = JSON.parse(node(root, cli, "compat", dir, "--json"));
    assert.deepEqual(matrix.cells.map((cell) => cell.version), ["0.4.0-alpha.1", "0.4.0-rc.1"]);
    assert.ok(matrix.cells.every((cell) => cell.inference === "matched" && cell.status === "unverified"));
    const plan = JSON.parse(node(root, cli, "add", dir, "--feature", "language", "--json"));
    assert.equal(plan.written, 0);
    assert.ok(!plan.blocked);
    const result = JSON.parse(node(root, cli, "check", dir, "--json"));
    assert.equal(result.errors + result.warnings, 0);
    const verified = JSON.parse(node(root, cli, "verify", dir, "--json"));
    assert.equal(verified.exitCode, 0);
    assert.deepEqual(verified.stages.find(s => s.id === "check").evidence, result);
    assert.equal(verified.stages.find(s => s.id === "compat").status, "skipped");
    npm(dir, "install");
    if (layout === "settings") {
      verifySchemaRollback(dir);
      await preview(dir);
      await preview(dir, true);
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
    if (layout === "custom") {
      const pkg = join(dir, "package.json");
      const manifest = JSON.parse(readFileSync(pkg, "utf8"));
      writeFileSync(pkg, JSON.stringify({ ...manifest, dslyx: { surfaces: true } }));
      const folder = join(dir, "surfaces", "actions");
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        join(folder, "composer.tsx"),
        'export const meta = {}; export default function Action({React}) { return <button>Sample action</button> }',
      );
      const generate = (...args) =>
        JSON.parse(node(root, cli, "generate", dir, "--json", "--write", ...args));
      const entry = join(dir, "client.mjs");
      const source = readFileSync(entry, "utf8");
      const generated = generate();
      assert.equal(generated.written, 4);
      assert.equal(readFileSync(entry, "utf8"), source);
      writeFileSync(
        entry,
        generated.next[1] + "\n" + source.replace("apply(ctx) {", "apply(ctx) { mountSurfaces(ctx, React);"),
      );
      assert.equal(generate().written, 0);
      npm(dir, "run", "build");
      assert.match(readFileSync(join(dir, "lib/client.js"), "utf8"), /Sample action/);
      writeFileSync(entry, source);
      assert.equal(generate("--rollback").written, 4);
      npm(dir, "run", "build");
      assert.doesNotMatch(readFileSync(join(dir, "lib/client.js"), "utf8"), /Sample action/);
    }
  }
  console.log("Installed package, exports, preview, checker, 3 templates and surface rollback passed");
  if (previous) prepareLegacy();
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
  assert.equal(git("rev-parse", "HEAD"), commit, "Candidate commit changed during checks");
  if (clean) assert.equal(git("status", "--porcelain"), "", "Checkout changed during checks");
  if (frozen) verifyCandidate(frozen, commit, pack.integrity);
  console.log("Verified candidate:", target);
  mkdirSync(target, { recursive: true });
  copyFileSync(join(root, pack.filename), join(target, pack.filename));
  writeFileSync(
    receipt,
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
        frozen: Boolean(frozen),
        previousIntegrity: previous ? previousIntegrity : null,
        lifecycle: hostVersions.length
          ? [
              "save",
              "conflict",
              "rebase",
              "reload",
              "restart",
              "constraint-change",
              "inherit",
              "remove",
              ...(previous ? ["RC3-upgrade"] : []),
            ]
          : [],
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
