import { test } from "node:test";
import assert from "node:assert/strict";
import { template, assess } from "../scripts/study.mjs";

const pack = {
  version: "1.23.0",
  commit: "test-only",
  integrity: "test-only",
  size: 100,
  filename: "sample.tgz",
};
function measured(count = 5) {
  const data = template(pack, count);
  for (const [i, p] of data.participants.entries()) {
    p.developer = "dev-" + i;
    for (const row of [...p.tasks, ...p.numeric]) {
      const times = {
        reuse: 120,
        kit: 100,
        dslyx: row.phase === "connect" ? 110 : 80,
        code: 100,
        editor: 80,
      };
      Object.assign(row, {
        status: "complete",
        elapsedMs: times[row.method],
        errors: 0,
        help: 0,
        edited: ["client.ts"],
        generated: [],
        buildMs: [8, 12],
      });
    }
  }
  return data;
}
test("empty forms, duplicate participants, changed assignments and candidate mismatches cannot pass", () => {
  const study = template(pack);
  assert.equal(new Set(study.participants.map((p) => p.tasks.map((r) => r.method).join())).size, 6);
  const result = assess(study, pack);
  assert.equal(result.developers, 0);
  assert.equal(result.surfaces.stats, null);
  assert.equal(result.fields.decision, "hold");
  assert.equal(result.surfaces.decision, "hold");
  assert.throws(() => assess(study, { ...pack, integrity: "different" }), /mismatch/);
  const data = measured();
  data.participants[1].developer = "dev-0";
  assert.throws(() => assess(data, pack), /unique/);
  data.participants[1].developer = "dev-1";
  data.participants[1].tasks.reverse();
  assert.throws(() => assess(data, pack), /order/);
});
test("inclusive median thresholds use the faster control and paired participant totals", () => {
  const data = measured();
  data.participants[0].tasks.find((r) => r.method === "dslyx" && r.phase === "second").elapsedMs =
    9000;
  const result = assess(data, pack);
  assert.equal(result.surfaces.decision, "eligible");
  assert.equal(result.surfaces.stats.dslyx.followupMs, 320);
  assert.equal(result.surfaces.stats.dslyx.buildMs, 10);
  assert.equal(result.fields.decision, "eligible");
  for (const p of data.participants) {
    for (const r of p.tasks) if (r.method === "dslyx") r.elapsedMs++;
  }
  data.participants[0].tasks.find((r) => r.method === "dslyx").errors++;
  const over = assess(data, pack);
  assert.deepEqual(over.surfaces.reasons, ["initial-time", "followup-time", "more-errors"]);
  assert.equal(over.fields.decision, "eligible");
});
test("failures, abandonment and editor failures remain separate from successful timings", () => {
  const data = measured(6);
  data.participants[0].tasks[0].status = "failed";
  data.participants[0].tasks[1].status = "abandoned";
  const result = assess(data, pack);
  assert.equal(result.surfaces.complete, 5);
  assert.equal(result.surfaces.decision, "hold");
  assert.deepEqual(
    result.surfaces.incomplete[0].outcomes.map((r) => r.status),
    ["failed", "abandoned"],
  );
  assert.equal(result.fields.decision, "eligible");
  data.participants[1].tasks[0].status = "failed";
  for (const p of data.participants) p.numeric.find((r) => r.method === "editor").elapsedMs++;
  const short = assess(data, pack);
  assert.ok(short.surfaces.reasons.includes("insufficient-sample"));
  assert.deepEqual(short.fields.reasons, ["editor-time"]);
  data.participants[0].tasks[1].errors = -1;
  assert.throws(() => assess(data, pack), /Invalid/);
});
test("receipts require the same frozen bytes and host lifecycle, never grant publication", () => {
  const pkg = { ...pack, mode: "package", clean: true, frozen: true, platform: "linux" };
  const platforms = ["linux", "darwin", "win32"].map((platform) => ({ ...pkg, platform }));
  const host = {
    ...pkg,
    mode: "hosts",
    hosts: 2,
    hostVersions: ["0.4.0-alpha.1", "0.4.0-rc.1"],
    lifecycle: [
      "save",
      "conflict",
      "rebase",
      "reload",
      "restart",
      "constraint-change",
      "inherit",
      "remove",
    ],
  };
  const result = assess(measured(), pack, [...platforms, host]);
  assert.deepEqual(result.verification, { missingOS: [], missingHosts: [], unmatchedReceipts: 0 });
  assert.equal(result.publication.decision, "hold");
  const missing = assess(measured(), pack, [
    pkg,
    { ...platforms[1], integrity: "other" },
    { ...platforms[2], clean: false },
    { ...host, frozen: false },
    { ...host, lifecycle: ["save"] },
  ]);
  assert.deepEqual(missing.verification.missingOS, ["darwin", "win32"]);
  assert.deepEqual(missing.verification.missingHosts, host.hostVersions);
});

test("five completions in a single order do not establish a crossover", () => {
  const data = template(pack, 25);
  const filled = measured(25);
  for (let i = 0; i < 25; i += 6) data.participants[i] = filled.participants[i];
  const result = assess(data, pack);
  assert.deepEqual(result.surfaces.reasons, ["order-imbalance"]);
  assert.deepEqual(result.fields.reasons, ["order-imbalance"]);
});

test("desktop observation, browser matrix and matching archive are mandatory even with fast participants", () => {
  const base = { ...pack, clean: true, frozen: true };
  const cases = ["peak", "breeder"].flatMap(example => ["dark", "light"].flatMap(theme =>
    ["normal", "slow"].map(scenario => ({ example, theme, scenario, locale: "ko", width: 661 }))));
  const digest = "a".repeat(64);
  const desktop = { ...base, mode: "windows-desktop", platform: "win32", windows: "11", dsh: "test",
    contrastTheme: "test", removed: true, restored: true, disposed: true, pluginSha256: digest,
    cases: [...Array.from({length:12}, (_, i) => "W" + String(i+1).padStart(2,"0")), "HC"].map(id =>
      ({id, evidence: "observed", normal:true, selected:true, disabled:true, arrows:true,
        enter:true, escape:true, save:true, restart:true})) };
  const common = [
    ...["linux", "darwin", "win32"].map(platform => ({...base, platform, mode:"package"})),
    {...base, mode:"hosts", hosts:2, hostVersions:["0.4.0-alpha.1","0.4.0-rc.1"],
      lifecycle:["save","conflict","rebase","reload","restart","constraint-change","inherit","remove"]},
    ...["visual","consumer","currency","hosts-pinned","desktop-kit","select-cost","chromium","firefox"]
      .map(mode => ({...base, mode, passed:true, pluginSha256:digest, browser:"test", cases})),
  ];
  const evaluate = (...extra) => assess(measured(), pack, [...common, ...extra]);
  assert.deepEqual(evaluate().missingChecks, ["windows-desktop"]);
  assert.equal(evaluate(desktop).defaults, "eligible");
  assert.equal(evaluate(desktop).publication.decision, "hold");
  assert.equal(assess(template(pack), pack, [...common, desktop]).defaults, "hold");
  assert.equal(evaluate(desktop, {...desktop, integrity:"wrong"}).technical, "hold");
  assert.equal(evaluate(desktop, {...desktop, removed: false}).technical, "hold");
  assert.equal(evaluate({...desktop, pluginSha256:"b".repeat(64)}).technical, "hold");
  desktop.cases.at(-1).escape = false;
  assert.equal(evaluate(desktop).technical, "hold");
  cases[0] = cases[1];
  assert.deepEqual(evaluate(desktop).missingChecks, ["chromium","firefox","windows-desktop"]);
});

test("a withdrawn last participant cannot be deleted to turn a hold into a pass", () => {
  const study = measured(6);
  study.participants.at(-1).tasks[0].status = "abandoned";
  assert.equal(assess(study, pack).surfaces.decision, "hold");
  study.participants.pop();
  assert.throws(() => assess(study, pack), /rows added or removed/);
});
