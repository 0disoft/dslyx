import { benchBuild } from "./bench-build.mjs";
import { chromium } from "playwright-core";
import { cpus } from "node:os";
const phases = process.argv.includes("--phases");
const standard = phases || process.argv.includes("--standard");
const code = await benchBuild(standard, phases);
const p95 = (times) => times.sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1];
async function run(partial) {
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-precise-memory-info"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e));
    if (standard) {
      // Match the local playground: row creation requires a secure context.
      await page.route("http://127.0.0.1/", (route) =>
        route.fulfill({ contentType: "text/html", body: "<main></main>" }),
      );
      await page.goto("http://127.0.0.1/");
    } else await page.setContent("<main></main>");
    await page.evaluate((flags) => Object.assign(window, flags), {
      partial,
      standard,
      timing: phases,
    });
    await page.addScriptTag({ content: code });
    await page.waitForFunction(
      () => document.querySelectorAll("input[type=number]").length === 5000,
    );
    const cdp = await page.context().newCDPSession(page);
    const samples = [];
    for (let i = 0; i < 35; i++) {
      const start = await page.evaluate(() => window.prepare());
      await page.keyboard.press(i % 2 ? "7" : "8");
      const sample = await page.evaluate((i) => window.complete(i), i);
      if (i >= 5) samples.push({ ...sample, start });
    }
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = (await cdp.send("Runtime.getHeapUsage")).usedSize;
    if (errors.length) throw Error("page errors");
    const events = await page.evaluate(() => window.events);
    const paint = samples.map(
      (s, i) => events.find(([t]) => t >= s.start && t < (samples[i + 1]?.start ?? Infinity))?.[1],
    );
    const keyPaint = paint.every(Number.isFinite) ? p95(paint) : null;
    const summary = {
      workload: phases ? "diagnostic" : standard ? "generated" : "pilot",
      partial,
      samples: samples.length,
      paints: paint.filter(Number.isFinite).length,
      ...(phases && {
        timings: Object.fromEntries(
          ["local", "external"].map((k) => [
            k,
            Object.fromEntries(
              Object.keys(samples[0][k]).map((key) => [key, p95(samples.map((s) => s[k][key]))]),
            ),
          ]),
        ),
      }),
      keyPaint,
      input: p95(samples.map((s) => s.input)),
      conflict: p95(samples.map((s) => s.conflict)),
      siblings: Math.max(...samples.map((s) => s.siblings)),
      externalSiblings: Math.max(...samples.map((s) => s.externalSiblings)),
      heap,
    };
    console.log(JSON.stringify({ browser: browser.version(), cpu: cpus()[0].model, ...summary }));
    return summary;
  } finally {
    await browser.close();
  }
}
if (phases) await run(false);
const results = [];
for (let i = 0; i < (phases ? 0 : 3); i++) {
  const pair = [];
  for (const mode of i % 2 ? [true, false] : [false, true]) pair[Number(mode)] = await run(mode);
  const [base, next] = pair;
  const input = base.keyPaint && next.keyPaint ? 1 - next.keyPaint / base.keyPaint : null,
    conflict = 1 - next.conflict / base.conflict,
    heap = next.heap / base.heap - 1;
  results.push({
    input,
    conflict,
    heap,
    pass:
      base.samples === 30 &&
      next.samples === 30 &&
      (!standard || next.externalSiblings === 0) &&
      next.siblings === 0 &&
      next.keyPaint !== null &&
      next.keyPaint <= 100 &&
      input >= 0.3 &&
      conflict >= 0.25 &&
      heap <= 0.1,
  });
}
if (!phases)
  console.log(
    JSON.stringify({ results, eligible: results.length === 3 && results.every((x) => x.pass) }),
  );
