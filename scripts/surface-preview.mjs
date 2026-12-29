import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { serve } from "../playground/server.mjs";
import { scaffold } from "../src/scaffold.mjs";
import { generate } from "../src/generate.mjs";

export async function surfacePreview(root) {
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1200, height: 860 },
  });
  const page = await context.newPage();
  const frame = page.frameLocator("iframe"),
    errors = [],
    external = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message));
  let server;
  await context.route("**/*", (route) => {
    if (route.request().url().startsWith(server.url)) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  async function open(entry, port = 0) {
    server = await serve({ entry, port });
    await page.goto(server.url + "#example=custom&locale=en&width=760");
  }
  try {
    for (const feature of ["list", "custom"]) {
      const dir = join(root, "dsh-" + feature);
      await scaffold("create", dir, feature, true);
      await open(dir);
      if (feature === "list") await frame.getByText("Sample A", { exact: true }).first().waitFor();
      else {
        const draft = frame.locator("textarea");
        await draft.fill("private");
        await page.getByLabel("언어").selectOption("ko");
        await frame.getByText("초안", { exact: true }).waitFor();
        assert.equal(await draft.inputValue(), "private");
      }
      await page.goto("about:blank");
      await server.close();
      server = null;
    }
    const dir = join(root, "dsh-surfaces");
    await scaffold("create", dir, "settings", true);
    const pkg = join(dir, "package.json");
    const manifest = { ...JSON.parse(readFileSync(pkg)), dslyx: { surfaces: true } };
    writeFileSync(pkg, JSON.stringify(manifest));
    mkdirSync(join(dir, "src/client"), { recursive: true });
    writeFileSync(
      join(dir, "src/client/index.tsx"),
      `
      export function apply(ctx){
        ctx.locale.register("kit",{ko:{title:"작업"},en:{title:"Work"}});
        ctx.slots.inject("main",()=>ctx.slots.register({name:"main",key:"kit",locale:"kit"},({t})=><label>{t("title")}<input /></label>));
      }`,
    );
    const folder = join(dir, "surfaces", "work");
    mkdirSync(folder, { recursive: true });
    const view = `export default function Panel({React,ctx,locale}) {
 const [value,set]=React.useState("");
 React.useLayoutEffect(()=>{
   window.active=(window.active??0)+1;
   const off=ctx.locale.subscribe(()=>{window.notified=(window.notified??0)+1});
   return ()=>{off();window.active--};
 },[]);
 return <input aria-label={"draft-"+locale} value={value} onChange={e=>set(e.target.value)}/>;
 }`;
    writeFileSync(
      join(folder, "settings.tsx"),
      'export const meta={namespace:"work-data"};' + view,
    );
    writeFileSync(
      join(folder, "sidebar.tsx"),
      'export const meta={label:"작업 기록"};export default function Icon(){return <span>W</span>}',
    );
    writeFileSync(join(folder, "main.tsx"), view);
    writeFileSync(join(folder, "composer.tsx"), "export const meta={};" + view);
    const extra = join(dir, "surfaces", "missing");
    mkdirSync(extra);
    writeFileSync(
      join(extra, "composer.tsx"),
      "export const meta={};export default function Missing({ctx}){return ctx.account.name}",
    );
    generate(dir, { write: true });
    await open(dir);
    const port = Number(new URL(server.url).port);
    await frame.locator(".dslyx-page").first().waitFor();
    const select = page.getByLabel("프로젝트 화면");
    const choose = (value) => select.selectOption(value);
    const input = frame.locator("input[aria-label^=draft]");
    await choose("kit");
    await frame.getByLabel("Work").fill("kit-only");
    await page.getByLabel("언어").selectOption("ko");
    assert.equal(await frame.getByLabel("작업").inputValue(), "kit-only");
    await page.getByLabel("언어").selectOption("en");
    await choose("settings:work");
    await input.fill("never-persist");
    await page.getByLabel("언어").selectOption("ko");
    await page.getByRole("button", { name: "다크 테마" }).click();
    await page.getByLabel("너비", { exact: true }).selectOption("320");
    await frame.getByLabel("draft-ko").waitFor();
    assert.equal(await input.inputValue(), "never-persist");
    await page.locator(".bookmark").click();
    await page.locator(".saved").waitFor();
    assert.ok(!page.url().includes("never-persist"));
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage).includes("never-persist"))));
    const realm = await page
      .locator("iframe")
      .elementHandle()
      .then((e) => e.contentFrame());
    for (let i = 0; i < 50; i++) {
      const sidebar = i % 2 === 0;
      await choose(sidebar ? "sidebar:work" : "composer:work");
      if (sidebar) await frame.getByRole("button", { name: /작업 기록/ }).click();
      else await frame.getByLabel("모의 입력창").waitFor();
      assert.equal(await input.inputValue(), "");
      assert.equal(await realm.evaluate(() => window.active), 1);
      await input.fill("draft" + i);
    }
    await page.getByLabel("언어").selectOption("en");
    await frame.getByLabel("draft-en").waitFor();
    assert.equal(await realm.evaluate(() => window.notified), 2);
    await choose("composer:missing");
    await frame
      .getByRole("alert")
      .filter({ hasText: /account.*DSH/ })
      .waitFor();
    assert.equal(await realm.evaluate(() => window.active), 0);
    await page.evaluate(() => (location.hash = "example=custom&surface=removed"));
    await frame
      .getByRole("alert")
      .filter({ hasText: /removed/ })
      .waitFor();
    await page.locator(".saved button").first().click();
    await frame.getByLabel("draft-ko").waitFor();
    assert.equal(await select.inputValue(), "settings:work");
    assert.equal(await input.inputValue(), "");
    await page.setViewportSize({ width: 360, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate((name) => {
      localStorage.setItem(
        "dslyx.playground.v1:" + name,
        JSON.stringify(["example=custom&locale=fr&width=480"]),
      );
      localStorage.setItem(
        "dslyx.playground.v2:" +
          JSON.stringify(name) +
          ":example=custom&locale=en&width=640&theme=light&scenario=normal",
        "1",
      );
    }, manifest.name);
    await page.reload();
    await frame.getByLabel("draft-ko").waitFor();
    await page.locator(".saved").nth(2).waitFor();
    const legacy = page.locator(".saved").filter({ hasText: "480px" }).locator("button").first();
    await legacy.scrollIntoViewIfNeeded();
    await legacy.click();
    await frame.locator(".dslyx-page").first().waitFor();
    assert.equal(await page.getByLabel("언어").inputValue(), "fr");
    await page.goto("about:blank");
    await server.close();
    server = null;
    const second = join(root, "dsh-second");
    await scaffold("create", second, "custom", true);
    const path = join(second, "package.json");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path)), name: manifest.name }));
    await open(second, port);
    await frame.locator("textarea").waitFor();
    assert.equal(await page.locator(".saved").count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(
      "Standalone list/custom, settings, 50 switches, scoped bookmarks, unknown ID, unsupported service, no duplicate subscriptions or external requests",
    );
  } catch (error) {
    console.error(
      (
        await frame
          .locator("body")
          .innerText({ timeout: 500 })
          .catch(() => "")
      ).slice(0, 350),
    );
    throw error;
  } finally {
    await browser.close();
    await server?.close();
  }
}
