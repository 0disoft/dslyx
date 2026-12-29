import { build } from "esbuild";
import { chromium } from "playwright-core";
import { cpus } from "node:os";
const code = (
  await build({
    entryPoints: ["scripts/pilot/bench-screen.mjs"],
    bundle: true,
    minify: true,
    write: false,
  })
).outputFiles[0].text;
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
    await page.setContent("<main></main>");
    await page.evaluate((value) => (window.partial = value), partial);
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
      partial,
      keyPaint,
      input: p95(samples.map((s) => s.input)),
      conflict: p95(samples.map((s) => s.conflict)),
      siblings: Math.max(...samples.map((s) => s.siblings)),
      heap,
    };
    console.log(JSON.stringify({ browser: browser.version(), cpu: cpus()[0].model, ...summary }));
    return summary;
  } finally {
    await browser.close();
  }
}
const results = [];
for (let i = 0; i < 3; i++) {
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
      next.siblings === 0 &&
      next.keyPaint !== null &&
      next.keyPaint <= 100 &&
      input >= 0.3 &&
      conflict >= 0.25 &&
      heap <= 0.1,
  });
}
console.log(JSON.stringify({ results, eligible: results.every((x) => x.pass) }));
