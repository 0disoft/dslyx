import assert from "node:assert/strict";
import { build } from "esbuild";
import { measureOptions, measureControlLayout } from "../../playground/measure.mjs";

async function mount(page, url) {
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
  return page.locator("#host");
}

async function checkLayout(host) {
  const language = host.locator("[data-dslyx-select=language]");
  const pair = host.locator("#action-pair");
  for (const width of [720, 320, 220]) {
    await pair.evaluate((el, w) => {
      el.style.width = w + "px";
      el.querySelector("span").style.maxWidth = w === 720 ? "none" : "7em";
      el.querySelector("button").style.minHeight = w === 320 ? "52px" : "40px";
    }, width);
    const [select, button, caption] = await pair.evaluate(el =>
      ["select", "button", "span"].map(tag => el.querySelector(tag).getBoundingClientRect()));
    if (width === 220) {
      assert.ok(button.top - select.bottom >= 11.5);
      assert.ok(Math.abs(select.width - button.width) <= 1);
    } else {
      assert.ok(button.left - select.right >= 11.5);
      assert.ok(Math.abs(select.top + select.bottom - button.top - button.bottom) <= 2);
      if (width === 320) assert.ok(caption.height > 30);
    }
    assert.equal(await pair.evaluate(measureControlLayout), undefined);
  }
  await pair.evaluate(el => {
    el.style.width = "320px";
    el.querySelector("button").style.transform = "translateY(-14px)";
  });
  assert.equal((await pair.evaluate(measureControlLayout)).code, "control-alignment");
  await pair.evaluate(el => el.querySelector("button").style.removeProperty("transform"));

  const grid = host.locator(".dslyx-controls:has(textarea)");
  for (const width of [320, 480, 720]) {
    await grid.evaluate((el, w) => el.style.width = w + "px", width);
    assert.equal(await grid.evaluate(measureControlLayout), undefined);
    const sizes = await grid.evaluate(el => [...el.querySelectorAll("select,input")].map(c => c.offsetHeight));
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    const gap = await grid.evaluate(el => {
      const last = el.querySelector("input").getBoundingClientRect();
      return el.querySelector("textarea").getBoundingClientRect().top - last.bottom;
    });
    assert.ok(Math.abs(gap - 12) < 1);
  }
  await grid.evaluate(el => el.style.columnGap = "0px");
  assert.equal((await grid.evaluate(measureControlLayout)).axis, "horizontal");
  await grid.evaluate(el => el.style.removeProperty("column-gap"));
  await grid.evaluate(el => el.style.rowGap = "0px");
  assert.equal((await grid.evaluate(measureControlLayout)).code, "control-gap");
  await grid.evaluate(el => el.style.removeProperty("row-gap"));
  const hindi = language.locator('option[lang=hi]');
  await language.selectOption("hi");
  assert.equal(await language.getAttribute("lang"), "hi");
  assert.equal(await host.locator(".dslyx-starter").evaluate(measureControlLayout), undefined);
  await hindi.evaluate(el => el.style.paddingTop = "20px");
  assert.equal((await host.locator(".dslyx-starter").evaluate(measureControlLayout)).code, "language-alignment");
  await hindi.evaluate(el => el.style.removeProperty("padding-top"));
  await language.selectOption("auto");
}

// Measure the rendered glyphs, not just the control border. Only the synthetic
// picker is captured, in memory. Exclude both the border and the native arrow.
async function checkInk(page) {
  const picker = page.locator("[data-dslyx-select=language]");
  await picker.evaluate(el => {
    el.style.cssText += ";font-size:16px;color:black;background:white;width:200px";
    el.blur();
  });
  async function centered(target, lang) {
    const png = await target.screenshot({ scale: "css" });
    const offset = await page.evaluate(async bytes => {
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const { width, height } = image;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      image.close();
      const { data } = ctx.getImageData(0, 0, width, height);
      let top = height, bottom = -1;
      for (let y = 3; y < height - 3; y++) {
        for (let x = 4; x < width - 36; x++) {
          if (data[4 * (y * width + x)] < 120) {
            top = Math.min(top, y);
            bottom = y;
          }
        }
      }
      return bottom < top ? null : (top + bottom + 1 - height) / 2;
    }, new Uint8Array(png));
    assert.ok(offset !== null && Math.abs(offset) <= 2, lang + " ink offset: " + offset);
  }
  const locales = ["en", "ko", "hi"];
  for (const lang of locales) {
    await picker.selectOption(lang);
    await picker.evaluate(el => el.blur());
    await centered(picker, lang);
  }
  // Only the fixture opts into a DOM picker. OS menus cannot be captured by Playwright.
  if (await page.evaluate(() => CSS.supports("appearance: base-select"))) {
    await page.addStyleTag({ content: `
      select[data-dslyx-select=language], select[data-dslyx-select=language]::picker(select) {
        appearance:base-select; color-scheme:light;
      }
      select[data-dslyx-select=language] option::checkmark { visibility:hidden }
    ` });
    await picker.click();
    for (const lang of locales) await centered(picker.locator('option[lang=' + lang + ']'), lang);
    await page.keyboard.press("Escape");
  }
}

export async function checkBrowserLayout(browser, url) {
  const page = await browser.newPage({ viewport: { width: 860, height: 720 } });
  try {
    await checkLayout(await mount(page, url));
    await checkInk(page);
  } finally {
    await page.close();
  }
}

export async function checkThemes(page, url, zoom, records) {
  const host = await mount(page, url);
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
  await checkLayout(host);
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
