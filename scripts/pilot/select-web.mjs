import assert from "node:assert/strict";
import { runWeb } from "../host.mjs";

export function exercise(cli, dir, project, phase, previous) {
  const ci = project.key === "ci";
  const extended = phase >= 2 && phase <= 4;
  const translated = phase === 3 || phase === 4;
  return runWeb(cli, dir + "-profile", {
    resume: phase !== 0,
    prepare: () => phase ? [] : [dir],
    async run({ page, button }) {
      await button("Account menu").click();
      await page.getByRole("menuitem", { name: /^Settings/ }).click();
      await button(ci ? "CI Diet" : "Natural Korean").click();
      const panel = page.locator("[data-nk-panel]");
      if (ci) await page.locator("#ci-diet-tab-billing").click();
      else await panel.locator("select[data-nk-language]").selectOption("en");
      const select = ci ? page.locator("#ci-diet-displayCurrency") : panel.locator(".nk-defaults select").first();
      const doc = async () => JSON.parse(await panel.locator('textarea[rows="14"]').inputValue());
      const choices = extended ? [...project.choices, project.extra] : project.choices;
      await select.waitFor();
      assert.deepEqual(await select.evaluate((el) => Array.from(el.options, (o) => o.value)), choices);
      if (previous) {
        assert.equal(await select.inputValue(), previous.saved);
        if (!ci) assert.deepEqual(await doc(), previous.document);
      }
      if (ci) {
        assert.equal(await select.locator("option").first().textContent(),
          (translated ? "Device default" : "Automatic") + " · USD");
      } else {
        const label = () => select.evaluate(el => el.labels[0].firstChild.textContent);
        const lang = panel.locator("select[data-nk-language]");
        await lang.selectOption("ko");
        assert.equal(await label(), translated ? "글쓰기 문체" : "추천 문체");
        await lang.selectOption("en");
        assert.equal(await label(), translated ? "Writing style" : "Style preset");
      }
      if (phase > 0 && phase < 5) {
        const pair = await select.locator("option").first().evaluate((o) => {
          const css = getComputedStyle(o);
          return [css.color, css.backgroundColor];
        });
        assert.notEqual(pair[0], pair[1]);
        assert.doesNotMatch(pair[1], /rgba|transparent/);
      }
      const keys = [];
      for (const key of ["Home", "ArrowDown", "End", "ArrowUp"]) {
        await select.press(key);
        assert.ok(await select.evaluate((el) => el === document.activeElement));
        keys.push(await select.inputValue());
      }
      assert.deepEqual(keys, [choices[0], choices[1], choices.at(-1), choices.at(-2)]);
      if (phase === 5) return { keys };
      const saved = phase === 2 ? project.extra : choices[phase % 2 + 1];
      await select.selectOption(saved);
      const apply = ci ? page.locator(".ci-diet-save") : button("Apply settings");
      await apply.click();
      if (ci) await page.locator(".ci-diet-status[role=status]").filter({ hasText: "Saved" }).waitFor();
      else await panel.getByText("Settings saved.", { exact: true }).waitFor();
      assert.equal(await select.inputValue(), saved);
      return { saved, keys, document: ci ? undefined : await doc() };
    },
  });
}
