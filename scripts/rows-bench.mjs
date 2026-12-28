import { build } from "esbuild";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import assert from "node:assert/strict";

const warmup = 5,
  count = 30;
const root = resolve(process.argv[2] ?? ".");
const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const code = (
  await build({
    entryPoints: ["scripts/rows-browser.mjs"],
    alias: {
      runtime: resolve(root, "src/starter.mjs"),
      sample: resolve(root, "playground/sample.mjs"),
    },
    bundle: true,
    minify: true,
    write: false,
  })
).outputFiles[0].text;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  args: ["--enable-precise-memory-info"],
});
const p95 = (a) => a.slice().sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1];
async function measure(size) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent("<main></main>");
  await page.evaluate((n) => (window.size = n), size);
  await page.addScriptTag({ content: code });
  await page.waitForFunction(() => document.querySelector('input[type="number"]'));
  assert.equal(await page.locator('input[type="number"]').count(), size);
  const cdp = await page.context().newCDPSession(page);
  const samples = [];
  for (let i = 0; i < warmup + count; i++) {
    const start = await page.evaluate(() => window.prepare());
    await page.keyboard.press(i % 2 ? "7" : "8");
    const result = await page.evaluate((n) => window.complete(n), i);
    if (i >= warmup) samples.push({ start, ...result });
  }
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = (await cdp.send("Runtime.getHeapUsage")).usedSize;
  const events = await page.evaluate(() => window.eventTimes());
  for (const [index, row] of samples.entries()) {
    // Event Timing omits short interactions below Chrome's 16 ms reporting floor.
    const event = events.find(
      ([t]) => t >= row.start && t < (samples[index + 1]?.start ?? Infinity),
    );
    row.keyPaint = event?.[1] ?? null;
  }
  await page.evaluate(() => window.checkEdges());
  assert.deepEqual(errors, []);
  await page.close();
  const summary = Object.fromEntries(
    ["keyPaint", "input", "move", "conflict", "restore", "host"].map((k) => {
      const times = samples.map((s) => s[k]);
      return [k, times.every(Number.isFinite) ? p95(times) : null];
    }),
  );
  return { size, heap, summary, samples, events };
}
try {
  console.log(
    JSON.stringify({ version, browser: browser.version(), cpu: cpus()[0].model, warmup, count }),
  );
  let gate;
  for (const n of [1000, 100, 5000]) {
    const result = await measure(n);
    console.log(JSON.stringify(result));
    console.error(n, result.summary);
    if (n === 1000) gate = result.summary.keyPaint;
  }
  if (gate === null)
    throw Error("Incomplete 1,000-row Event Timing data. No optimization decision.");
  console.log(JSON.stringify({ gateMs: 100, keyPaintP95: gate, aboveThreshold: gate > 100 }));
} finally {
  await browser.close();
}
