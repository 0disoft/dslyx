import { inspect, checkButton, checkOptions } from "../../playground/measure.mjs";
import { common } from "../../src/messages.mjs";
import { examples } from "../../playground/state.mjs";

export function* matrix() {
  for (const example of Object.keys(examples))
    for (const width of [360, 480, 760])
      for (const theme of ["light", "dark"])
        for (const locale of ["ko", "en", "zh", "hi", "es", "fr"])
          yield { example, width, theme, locale, scenario: "normal" };
}

export async function check(page, state, seed) {
  const { example, locale, width, theme } = state;
  const panel = page.frameLocator("iframe").locator(`.sample[lang="${locale}"][data-theme="${theme}"]`);
  const toggle = panel.getByRole("switch");
  const actions = panel.locator(".dslyx-actions");
  const cancel = actions.locator("button").first(),
    apply = actions.locator("button").last();
  const labels = common[locale];
  const scan = () => panel.evaluate(inspect, width);
  async function button(locator, name) {
    const issue = await locator.evaluate(checkButton);
    if (issue) return [issue[0], name, issue[1]];
  }
  await panel.waitFor();
  const contrast = await checkOptions(panel);
  if (contrast) return ["option-contrast", contrast.selector, contrast];
  if ((await panel.locator("h1").innerText()) !== examples[example]) return ["example", "h1", example];
  const data = example === "peak" ? "tbody td" : "dl dd";
  if ((await panel.locator(data).count()) !== (example === "peak" ? 48 : 3)) return ["content", data];
  if (seed) await seed({ panel, apply, cancel }, "initial");
  let issue = await scan();
  if (issue) return issue;
  if ((await toggle.getAttribute("aria-checked")) !== "true") return ["initial", "switch"];
  await toggle.focus();
  issue = await button(toggle, "switch");
  if (issue) return issue;
  await page.keyboard.press("Space");
  await actions.locator("button").nth(1).waitFor({ state: "attached" });
  if (seed) await seed({ panel, apply, cancel }, "editing");
  issue = await scan();
  if (issue) return issue;
  for (const [locator, name] of [
    [cancel, "common.cancel"],
    [apply, "common.apply"],
  ]) {
    await page.keyboard.press("Tab");
    issue = await button(locator, name);
    if (issue) return issue;
    if ((await locator.innerText()) !== labels[name])
      return ["translation", name, await locator.innerText()];
  }
  await page.keyboard.press("Enter");
  const status = actions.getByRole("status");
  await status.waitFor();
  issue = await scan();
  if (issue) return issue;
  if ((await status.innerText()) !== labels["common.saved"])
    return ["translation", "common.saved", await status.innerText()];
  if (
    (await toggle.getAttribute("aria-checked")) !== "false" ||
    (await actions.locator("button").count())
  )
    return ["save", "switch"];
  return button(toggle, "switch after save");
}
