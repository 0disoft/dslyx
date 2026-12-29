import { build } from "esbuild";
import { chromium } from "playwright-core";
import { isDeepStrictEqual as same } from "node:util";
import { fileURLToPath } from "node:url";
import { createEditor, hostForm } from "../../src/settings.mjs";
import { groups } from "./profile-form.mjs";
import { session } from "./replay-model.mjs";

const steps = [
  ["add", "a"],
  ["edit", "a", 1, 31],
  ["add", "a"],
  ["edit", "a", 2, 32],
  ["select", "b"],
  ["add", "b"],
  ["edit", "b", 1, 41],
  ["add", "b"],
  ["edit", "b", 2, 42],
  ["apply", "refused"],
  ["retry"],
  ["select", "a"],
  ["move", "a", 2],
  ["apply"],
  ["unset", "a", 1],
  ["cancel"],
  ["edit", "a", 1, 51],
  ["select", "b"],
  ["edit", "b", 1, 52],
  ["delete", "a"],
  ["choose"],
  ["confirm"],
  ["apply"],
];

let referenceStep = 0;
async function reference() {
  const model = await session();
  const editor = createEditor({ form: hostForm("pilot", model.form), groups, fields: [] });
  const states = [];
  let selected = "a",
    choices = [];
  try {
    for (const [action, id, n, value] of steps) {
      referenceStep++;
      const key = () => model.key(id, n);
      const target = () => editor.target(id + "limit", key());
      switch (action) {
        case "select":
          selected = id;
          break;
        case "add":
          model.bind(id, editor.addRow(id));
          break;
        case "edit":
          editor.set(target(), value);
          break;
        case "move":
          editor.moveRow(id, key(), model.key(id, 1));
          break;
        case "unset":
          editor.unset(target());
          break;
        case "cancel":
          editor.discard();
          break;
        case "delete":
          await model.remove(id);
          choices = [-1, 0];
          break;
        case "choose":
          choices = [1, 0];
          break;
        case "confirm": {
          const s = editor.getSnapshot();
          if (
            !editor.resolveReview(
              s,
              s.review.map((item, i) => ({ item, action: choices[i] ? "discard" : "keep" })),
            )
          )
            throw Error();
          choices = [];
          break;
        }
        case "apply":
        case "retry": {
          const result = await editor.save();
          if (result !== (id ?? "applied")) throw Error();
          break;
        }
        default:
          throw Error();
      }
      const state = model.capture(editor, selected);
      const shown = state.data[selected === "a" ? 0 : 1].draft;
      // Independent expectations keep a shared model bug from passing both runs.
      const [a, b] = state.data;
      if (
        id === "refused" &&
        (state.state !== "failed" ||
          state.requests !== 1 ||
          a.persisted.length ||
          b.persisted.length)
      )
        throw Error();
      if (
        action === "retry" &&
        (state.requests !== 2 ||
          !same(a.persisted, [
            [1, 31, true],
            [2, 32, true],
          ]) ||
          !same(b.persisted, [
            [1, 41, true],
            [2, 42, true],
          ]))
      )
        throw Error();
      if (
        action === "move" &&
        (!same(shown, [
          [2, 32, true],
          [1, 31, true],
        ]) ||
          !same(b.draft, b.persisted))
      )
        throw Error();
      if (
        action === "unset" &&
        (!same(shown[1], [1, 10, true]) ||
          !same(a.persisted, [
            [2, 32, true],
            [1, 31, true],
          ]))
      )
        throw Error();
      if (
        action === "cancel" &&
        (!same(a.draft, a.persisted) || state.changes || state.requests !== 3)
      )
        throw Error();
      if (
        action === "delete" &&
        !same(state.review, [
          ["a", 1, "missing", false, true],
          ["b", 1, "independent", true, false],
        ])
      )
        throw Error();
      if (
        action === "confirm" &&
        (state.changes !== 1 || a.persisted !== null || b.draft[0][1] !== 52)
      )
        throw Error();
      states.push({
        ...state,
        choices,
        order: shown.map((r) => r[0]),
        values: shown.map((r) => String(r[1])),
      });
    }
    const final = states.at(-1);
    if (
      final.requests !== 4 ||
      !same(final.writes[0], final.writes[1]) ||
      !same(final.writes[2], [3, [["set", "a", "order", null, null, [2, 1]]]]) ||
      !same(final.writes[3], [5, [["set", "b", "rules", 1, "limit", 52]]]) ||
      final.state !== "ready" ||
      final.data[0].persisted !== null ||
      !same(final.data[1].persisted, [
        [1, 52, true],
        [2, 42, true],
      ])
    )
      throw Error();
    return states;
  } finally {
    editor.dispose();
  }
}

async function perform(page, [action, id, n, value], before) {
  const panel = page.getByRole("tabpanel");
  const buttons = page.locator(".dslyx-actions > button");
  const index = before?.order.indexOf(n);
  if (n !== undefined && (index < 0 || before.selected !== id)) throw Error();
  switch (action) {
    case "select":
      await page
        .getByRole("tab")
        .nth(id === "a" ? 0 : 1)
        .click();
      break;
    case "add":
      await panel.locator("[data-add-group]").click();
      await page.evaluate((id) => window.pilot.bind(id), id);
      break;
    case "edit":
      await panel.locator("input[type=number]").nth(index).fill(String(value));
      break;
    case "move":
      await panel
        .locator("[data-row-key]")
        .nth(index)
        .getByRole("button", { name: /^Move up/ })
        .click();
      break;
    case "unset":
      await panel.locator("input[type=number]").nth(index).locator("..").locator("button").click();
      break;
    case "cancel":
      await buttons.first().click();
      break;
    case "delete":
      await page.evaluate((id) => window.pilot.remove(id), id);
      break;
    case "choose":
      await page.getByRole("radio", { name: /^Use latest · First limit/ }).check();
      break;
    case "apply":
    case "retry":
    case "confirm":
      await buttons.last().click();
      break;
    default:
      throw Error();
  }
}

async function compare(browser, code, states, fault, partial) {
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  let step = 0;
  try {
    await page.route("**/*", (route) =>
      route.request().url() === "http://localhost/"
        ? route.fulfill({ contentType: "text/html", body: "<!DOCTYPE html><body></body>" })
        : route.abort(),
    );
    await page.goto("http://localhost/");
    await page.evaluate((mode) => (window.partial = mode), partial);
    await page.addScriptTag({ content: code });
    await page.waitForFunction(() => window.pilot?.ready());
    for (const [i, s] of steps.entries()) {
      step = i + 1;
      await perform(page, s, states[i - 1]);
      await page.waitForFunction(() => window.pilot.ready());
      if (step === fault?.step) {
        const panel = page.getByRole("tabpanel");
        if (fault.code === "parent") await page.getByRole("tab").first().click();
        if (fault.code === "order")
          await panel
            .locator("[data-row-key]")
            .last()
            .getByRole("button", { name: /^Move up/ })
            .click();
        if (fault.code === "binding")
          await panel
            .locator("[data-row-key]")
            .first()
            .evaluate((el) => (el.dataset.rowGroup = "a"));
        if (fault.code === "panel") await panel.evaluate((el) => (el.hidden = true));
      }
      const actual = await page.evaluate(() => window.pilot.read());
      const expected = states[i];
      if (actual.issue) return { step, code: actual.issue };
      for (const key of [
        "selected",
        "order",
        "values",
        "choices",
        "review",
        "requests",
        "operations",
        "writes",
        "revision",
        "state",
        "changes",
        "data",
      ])
        if (!same(actual[key], expected[key]))
          return { step, code: key === "selected" ? "parent" : key };
    }
    return { step, code: "passed" };
  } catch {
    return { step, code: "execution" };
  } finally {
    await page.close();
  }
}

let browser;
try {
  const states = await reference();
  referenceStep = 0;
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("./replay-screen.mjs", import.meta.url))],
    bundle: true,
    write: false,
    logLevel: "silent",
  });
  browser = await chromium.launch({ channel: "chromium" });
  modes: for (const partial of [false, true])
    for (const expected of [
      { step: steps.length, code: "passed" },
      { step: 5, code: "parent" },
      { step: 13, code: "order" },
      { step: 18, code: "panel" },
      { step: 9, code: "binding" },
    ]) {
      const report = await compare(
        browser,
        outputFiles[0].text,
        states,
        expected.code === "passed" ? undefined : expected,
        partial,
      );
      const diagnostic = JSON.stringify(report);
      if (!/^\{"step":\d+,"code":"[a-z]+"\}$/.test(diagnostic)) throw Error();
      console.log(diagnostic);
      if (!same(report, expected)) {
        process.exitCode = 1;
        break modes;
      }
    }
} catch {
  console.error(
    JSON.stringify({ step: referenceStep, code: referenceStep ? "reference" : "unavailable" }),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
}
