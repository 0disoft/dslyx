import { browserEngine } from "./browser.mjs";
import { serve } from "./server.mjs";
import { encode } from "./state.mjs";
import { languages } from "../src/messages.mjs";
import { inspect, checkButton, checkOptions, measureControlLayout } from "./measure.mjs";
import { statSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const smoke = ["ko-320-light-normal", "fr-320-dark-conflict", "en-760-light-conflict"];
export function visualCases() {
  const cases = [];
  for (const { id: locale } of languages)
    for (const width of [320, 480, 760])
      for (const theme of ["light", "dark"])
        for (const scenario of ["normal", "conflict"]) {
          const state = {
            example: "custom",
            locale,
            width,
            theme,
            scenario,
            ...(width === 320 ? { stress: "long" } : {}),
          };
          cases.push({
            id: [locale, width, theme, scenario].join("-"),
            state,
            hash: "#" + encode(state),
          });
        }
  return cases;
}

async function exercise(page, state) {
  const panel = page.frameLocator("iframe").locator(`.dslyx-page[lang="${state.locale}"]`);
  const actions = panel.locator(".dslyx-actions");
  const cancel = actions.locator(":scope > button").first();
  const submit = actions.locator(":scope > button").last();
  let stage = "open",
    selector = ".dslyx-page";
  const fail = (code, target = selector) => ({ code, stage, selector: target });
  async function scan() {
    const contrast = await checkOptions(panel);
    if (contrast) return { code: "option-contrast", stage, ...contrast };
    const layout = await panel.evaluate(measureControlLayout);
    if (layout) return { stage, ...layout };
    const result = await panel.evaluate(inspect, state.width);
    if (result) return fail(result[0], result[1]);
    const cut = await panel.evaluate((root) => {
      for (const el of root.querySelectorAll(".dslyx-row label, .dslyx-tabs button")) {
        if (!el.getClientRects().length) continue;
        const box = el.closest(".dslyx-row") ? el.parentElement : el;
        if (
          box.scrollHeight > box.clientHeight + 1 ||
          box.scrollWidth > box.clientWidth + 1 ||
          (el.clientWidth &&
            (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
        )
          return el.htmlFor
            ? 'label[for="' + CSS.escape(el.htmlFor) + '"]'
            : '[aria-controls="' + CSS.escape(el.getAttribute("aria-controls")) + '"]';
      }
    });
    if (cut) return fail("clipped", cut);
  }
  async function measure(target, css) {
    if (!(await target.evaluate((el) => el === document.activeElement))) return fail("focus", css);
    const problem = await target.evaluate(checkButton);
    if (problem) return fail(problem[0], css);
  }
  async function submitDraft() {
    selector = ".dslyx-actions > button:first-of-type";
    const stops = await panel.locator("button,input,select,textarea,a,[tabindex]").count();
    for (let n = 0; n <= stops; n++) {
      await page.keyboard.press("Tab");
      const focused = await actions.evaluate((root) => {
        const buttons = root.querySelectorAll(":scope > button");
        if (document.activeElement === buttons[0]) return "cancel";
        if (document.activeElement === buttons[buttons.length - 1]) return "submit";
      });
      if (focused === "cancel") break;
      if (focused === "submit") return fail("focus");
    }
    const problem = await measure(cancel, selector);
    if (problem) return problem;
    selector = ".dslyx-actions > button:last-of-type";
    await page.keyboard.press("Tab");
    const issue = await measure(submit, selector);
    if (issue) return issue;
    await page.keyboard.press("Enter");
  }
  try {
    await panel.waitFor();
    const tabs = panel.getByRole("tab");
    const count = await tabs.count();
    let active = 0;
    const controls = panel.locator(".dslyx-field :is(input,select):visible:enabled");
    let target;
    for (let i = 0; i < Math.max(1, count); i++) {
      const issue = await scan();
      if (issue) return issue;
      if (!target) {
        const position = await controls.evaluateAll((nodes) =>
          nodes.findIndex((el) => {
            if (el.readOnly) return false;
            if (el.type === "select-one")
              return [...el.options].some((opt) => !opt.disabled && opt.value !== el.value);
            if (el.type === "number") return !el.min || !el.max || +el.min < +el.max;
            return el.type === "checkbox" || (el.type === "text" && el.maxLength !== 0);
          }),
        );
        if (position >= 0) target = { index: i, position };
      }
      if (count > 1) {
        selector = `.dslyx-tabs button:nth-child(${((i + 1) % count) + 1})`;
        if (i === 0) await tabs.first().focus();
        await page.keyboard.press("ArrowRight");
        active = (i + 1) % count;
        if (
          (await tabs.nth(active).getAttribute("aria-selected")) !== "true" ||
          !(await tabs.nth(active).evaluate((el) => el === document.activeElement))
        )
          return fail("focus");
      }
    }
    if (!target) return fail("no-editable-field", ".dslyx-field");
    if (target.index !== active) await tabs.nth(target.index).click();
    stage = "edit";
    const control = controls.nth(target.position);
    selector = await control.evaluate((el) => "#" + CSS.escape(el.id));
    await control.focus();
    if (!(await control.evaluate((el) => el === document.activeElement && el.tabIndex >= 0)))
      return fail("focus");
    const prior = await control.evaluate((el) => (el.type === "checkbox" ? el.checked : el.value));
    const key = await control.evaluate((el) => {
      if (el.type === "checkbox") return "Space";
      if (el.type === "select-one") return el.selectedIndex === 0 ? "ArrowDown" : "ArrowUp";
      if (el.type === "number")
        return el.max !== "" && +el.value >= +el.max ? "ArrowDown" : "ArrowUp";
      return el.value === "a" ? "b" : "a";
    });
    if (key === "a" || key === "b") await control.selectText();
    await page.keyboard.press(key);
    await submit.waitFor();
    const readValue = () =>
      control.evaluate((el) => (el.type === "checkbox" ? el.checked : el.value));
    const draft = await readValue();
    stage = "save";
    let issue = (await scan()) || (await submitDraft());
    if (issue) return issue;
    if (state.scenario === "conflict") {
      stage = "conflict";
      await actions.getByRole("alert").waitFor();
      if ((await readValue()) !== draft) return fail("lost-draft");
      await control.focus();
      issue = await submitDraft();
      if (issue) return issue;
      await actions.getByRole("alert").waitFor({ state: "detached" });
      stage = "retry";
      await control.focus();
      issue = await submitDraft();
      if (issue) return issue;
    }
    stage = "saved";
    await submit.waitFor({ state: "detached" });
    if ((await readValue()) !== draft || !(await control.locator("..").locator("button").count()))
      return fail("save");
    const savedIssue = await scan();
    if (savedIssue) return savedIssue;
    const restore = actions.locator(".dslyx-restores button");
    if ((await restore.count()) === 1) {
      stage = "restore";
      await restore.click();
      if ((await readValue()) !== prior) return fail("restore");
      await control.focus();
      const issue = await submitDraft();
      if (issue) return issue;
      await submit.waitFor({ state: "detached" });
      if ((await readValue()) !== prior) return fail("restore");
    }
    return await scan();
  } catch (error) {
    return fail(error.name === "TimeoutError" ? "timeout" : "runtime");
  }
}

export async function visual(dir, options) {
  const replay = options.replay
    ? await (await import("./visual-replay.mjs")).prepareReplay(dir, options.replay)
    : null;
  const all = visualCases();
  const cases = all.filter((c) =>
    options.case ? c.id === options.case : options.full || smoke.includes(c.id),
  );
  if (!cases.length) throw Error("Unknown case ID. Use an ID from the visual report.");
  if (!statSync(dir).isDirectory()) throw Error("Pass a settings project directory.");
  const engine = browserEngine();
  const server = await serve({ entry: dir, port: 0, replay: Boolean(replay) });
  let browser;
  try {
    if (server.screen !== "settings.section") throw Error("Expected a dslyx settings project.");
    browser = await engine.launch({
      channel: existsSync(engine.executablePath()) ? "chromium" : "chrome",
    });
    let output;
    if (options.out) {
      const parent = resolve(options.out);
      mkdirSync(parent, { recursive: true });
      output = mkdtempSync(join(parent, "dslyx-visual-"));
    }
    const results = [];
    for (const item of replay ? [replay.item] : cases) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        serviceWorkers: "block",
      });
      try {
        await context.route("**/*", (r) =>
          r.request().url().startsWith(server.url) ? r.continue() : r.abort(),
        );
        const page = await context.newPage();
        page.setDefaultTimeout(4000);
        await page.goto(server.url + item.hash);
        if (replay) {
          results.push(await replay.run(page));
          continue;
        }
        const issue = await exercise(page, item.state);
        const screenshot = issue && output ? item.id + ".png" : undefined;
        if (screenshot) await page.screenshot({ path: join(output, screenshot) });
        results.push({ ...item, ok: !issue, issue, screenshot });
      } finally {
        await context.close();
      }
    }
    const report = { cases: results, failed: results.filter((r) => !r.ok).length, output };
    if (output)
      writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n", {
        flag: "wx",
      });
    return report;
  } finally {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  }
}
