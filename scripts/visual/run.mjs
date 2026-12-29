import { checkThemes } from "./options.mjs";
import { translationDemo } from "./translation.mjs";
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve } from "../../playground/server.mjs";
import { encode } from "../../playground/state.mjs";
import { matrix, check } from "./check.mjs";
import { controls } from "./controls.mjs";

const dir = "artifacts/visual";
await mkdir(dir, { recursive: true });
const results = [];
const options = [];
const server = await serve({ port: 0 });
const extension = fileURLToPath(new URL("./zoom", import.meta.url));
let context;
try {
  context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    viewport: null,
    args: [
      "--window-size=1440,1000",
      "--disable-extensions-except=" + extension,
      "--load-extension=" + extension,
    ],
  });
  const page = context.pages()[0];
  page.setDefaultTimeout(4000);
  const worker =
    context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 10000 }));
  async function run(state, control = {}, zoom = 1) {
    const id = [state.example, state.width, state.theme, state.locale, control.name ?? zoom].join("-");
    const hash = "#" + encode(state);
    let issue;
    try {
      await page.goto(server.url + "?case=" + id + hash);
      await page.waitForFunction((ratio) => Math.abs(devicePixelRatio - ratio) < 0.01, base.dpr * zoom);
      issue = await check(page, state, control.seed);
    } catch (error) {
      issue = ["runtime", error.message];
    }
    const { expected } = control;
    const ok = expected ? issue?.[0] === expected[0] && issue[1] === expected[1] : !issue;
    const record = { id, state, hash, zoom, expected, issue, ok };
    results.push(record);
    if (issue || !ok) {
      console.log(ok ? "Detected" : "FAIL", id, issue ?? "undetected");
      await page.screenshot({ path: dir + "/" + id + ".png" });
    }
  }
  const cases = [...matrix()];
  await page.goto(server.url);
  const base = await page.evaluate(() => ({ width: innerWidth, dpr: devicePixelRatio }));
  async function setZoom(factor) {
    const actual = await worker.evaluate(async (value) => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.tabs.setZoom(tab.id, value);
      return chrome.tabs.getZoom(tab.id);
    }, factor);
    if (actual !== factor) throw Error("Unexpected tab zoom " + actual);
    await page.waitForFunction(([w, z]) => Math.abs(innerWidth * z - w) <= 1, [base.width, factor]);
  }
  await setZoom(1.25);
  await checkThemes(page, server.url, 1.25, options);
  for (const example of ["peak", "breeder"])
    await run({ ...cases[0], example, width: 480, theme: "dark" }, {}, 1.25);
  await setZoom(1);
  await checkThemes(page, server.url, 1, options);
  for (const state of cases) await run(state);
  for (const control of controls) await run(cases[0], control);
  const failed = results.filter((r) => !r.ok).length;
  console.log(results.length, "cases,", failed, "unexpected results");
  if (failed) process.exitCode = 1;
  await translationDemo(page, dir);
} finally {
  await writeFile(dir + "/options.json", JSON.stringify(options, null, 2) + "\n");
  await writeFile(dir + "/report.json", JSON.stringify(results, null, 2) + "\n");
  await context?.close();
  await server.close();
}
