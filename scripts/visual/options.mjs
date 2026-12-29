import assert from "node:assert/strict";
import { build } from "esbuild";
import { measureOptions } from "../../playground/measure.mjs";

export async function checkThemes(page, url, zoom, records) {
  const bundle = await build({
    entryPoints: ["scripts/visual/options.jsx"], bundle: true, write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const target = url + "option-test";
  await page.route(target, (route) => route.fulfill({
    contentType: "text/html", body: '<!doctype html><main id="host"></main>',
  }), { times: 1 });
  await page.goto(target);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const host = page.locator("#host");
  const language = host.locator("[data-dslyx-select=language]");
  const currency = host.locator("#currency");
  const legacy = host.locator("#legacy");
  await currency.waitFor();
  for (const os of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: os });
    for (const panel of ["light", "dark"]) {
      for (const scheme of [panel, "normal"]) {
        await host.evaluate((el, { os, panel, scheme }) => {
          document.documentElement.style.colorScheme = os;
          el.style.colorScheme = scheme;
          el.style.color = panel === "dark" ? "white" : "black";
          el.style.backgroundColor = panel === "dark" ? "black" : "white";
        }, { os, panel, scheme });
        const rows = await host.evaluate(measureOptions);
        records.push({ zoom, os, panel, scheme, rows });
        assert.equal(rows.length, 3);
        for (const row of rows) {
          assert.equal(row.reason, null, JSON.stringify(row));
          assert.ok(row.ratio >= 4.5);
          if (scheme !== "normal")
            assert.equal(row.backgroundColor === "rgb(255, 255, 255)", scheme === "light");
        }
        assert.equal(await currency.inputValue(), "KRW");
        assert.equal(await legacy.inputValue(), "retired");
        assert.ok(await legacy.evaluate((el) => {
          const [old, next] = el.options;
          return old.selected && old.disabled && !next.disabled &&
            getComputedStyle(old).color !== getComputedStyle(next).color;
        }));
      }
    }
  }
  assert.equal(await host.locator("#custom option").evaluate((el) => getComputedStyle(el).color),
    "rgb(255, 0, 0)");
  for (const control of [language, currency]) {
    const initial = await control.inputValue();
    await control.click();
    await page.keyboard.press("Escape");
    await control.press("ArrowDown");
    assert.notEqual(await control.inputValue(), initial);
    await control.press("Home");
    assert.equal(await control.inputValue(), control === language ? "auto" : "");
  }
  await legacy.press("Home");
  assert.equal(await legacy.inputValue(), "");
  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(await currency.evaluate((el) => getComputedStyle(el).forcedColorAdjust), "auto");
  await page.emulateMedia({ forcedColors: null, colorScheme: null });
  await page.addStyleTag({ content: "#currency option{color:white!important;background:white!important}" });
  const bad = (await host.evaluate(measureOptions)).filter((row) => row.reason);
  records.push({ zoom, expected: "low-contrast", rows: bad });
  assert.equal(bad.length, 1);
  assert.equal(bad[0].ratio, 1);
  assert.equal(bad[0].reason, "low-contrast");
}
