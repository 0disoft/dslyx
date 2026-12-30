import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { definePages, visibleCategories, searchItems, moveIndex } from "dslyx/pages";
import { createSettingsUI } from "dslyx/react";
import { createI18n } from "dslyx/i18n";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import pages from "../fixtures/pages/dslyx.pages.json" with { type: "json" };

test("page, category and cross-category item duplicates block all slot registration", () => {
  const { registerPages } = createSettingsUI({});
  const ctx = { slots: { inject: () => assert.fail("partial registration") } };
  for (const change of [
    (data) => data.push(data[0]),
    (data) => data[0].categories.push(data[0].categories[0]),
    (data) => data[0].categories[1].items.push(data[0].categories[0].items[0]),
  ]) {
    const data = structuredClone(pages);
    change(data);
    assert.throws(() => registerPages(ctx, { pages: data }), /duplicate id/);
  }
});

test("the CLI fails prebuild on invalid page data and reports the conflicting id", (t) => {
  const root = mkdtempSync(join(tmpdir(), "dslyx-pages-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function run(data) {
    writeFileSync(join(root, "dslyx.pages.json"), JSON.stringify(data));
    return spawnSync(process.execPath, ["bin/dslyx.mjs", "check", root, "--json"], { encoding: "utf8" });
  }
  assert.equal(run(pages).status, 0);
  const result = run([...pages, pages[0]]);
  assert.equal(result.status, 2);
  assert.match(JSON.parse(result.stdout).error, /dslyx.pages.json.*duplicate id: dslyx-rules/);
});

test("categories and items have stable ids, labels and nonempty lists", () => {
  assert.throws(() => definePages([]), /nonempty/);
  for (const bad of [{ id: "has space" }, { label: " " }, { items: [] }, { when: 42 }]) {
    const data = structuredClone(pages);
    Object.assign(data[0].categories[0], bad);
    assert.throws(() => definePages(data));
  }
  const data = structuredClone(pages);
  data[1].categories = data[0].categories;
  assert.equal(definePages(data).length, 3);
});

test("search and tabs share visibility, ordering and localization without mutating definitions", () => {
  const page = structuredClone(pages[0]);
  const translate = (key) =>
    ({ rules: "검사 규칙", atomicTitle: "데이터베이스", missingHint: "누락된 행" })[key] ?? key;
  const search = (q, flags) =>
    searchItems(visibleCategories(page, flags), q, translate).map((r) => r.item.id);
  assert.deepEqual(search(" 검사 "), ["missing", "atomic", "stale"]);
  assert.deepEqual(search("규칙 데이터"), ["atomic"]);
  assert.deepEqual(search("누락된"), ["missing"]);
  assert.deepEqual(search("ＰＥＲＳＩＳＴ"), ["persist"]);
  assert.deepEqual(search(" "), []);
  assert.deepEqual(search("internal"), []);
  assert.deepEqual(search("internal", Object.create({ debug: true })), []);
  assert.deepEqual(search("internal", { debug: false }), []);
  assert.deepEqual(search("internal", { debug: true }), ["internal"]);
  assert.deepEqual(page, pages[0]);
  page.categories[0].when = "allowed";
  assert.deepEqual(search("검사"), []);
  assert.deepEqual(
    visibleCategories(page).map((c) => c.id),
    ["limits"],
  );
  page.categories[1].items.forEach((item) => (item.when = "debug"));
  assert.deepEqual(visibleCategories(page), []);
});

test("arrow navigation wraps and Home/End address the visible range", () => {
  assert.equal(moveIndex("ArrowLeft", 0, 3), 2);
  assert.equal(moveIndex("ArrowRight", 2, 3), 0);
  assert.equal(moveIndex("ArrowUp", 0, 1), 0);
  assert.equal(moveIndex("ArrowDown", 0, 3), 1);
  assert.equal(moveIndex("Home", 1, 3), 0);
  assert.equal(moveIndex("End", 0, 3), 2);
});

test("review links share a visible item index and exclude hidden targets", (t) => {
  const { SettingsPage } = createSettingsUI(React);
  const store = createI18n({ pluginId: "review-links", storage: null });
  t.after(store.dispose);
  let reads = 0;
  const items = Array.from({ length: 100 }, (_, i) => ({
    label: "Field " + i,
    get id() {
      reads++;
      return "field" + i;
    },
  }));
  const page = {
    id: "settings",
    label: "Settings",
    categories: [
      { id: "general", label: "General", items },
      { id: "extra", label: "Extra", items: [{ id: "optional", label: "Optional", when: "on" }] },
    ],
  };
  for (const on of [false, true]) {
    let locate;
    renderToStaticMarkup(
      React.createElement(SettingsPage, {
        page,
        store,
        flags: { on },
        actions(props) {
          locate = props.locate;
          return null;
        },
      }),
    );
    reads = 0;
    for (let i = 0; i < items.length; i++) assert.equal(typeof locate("field" + i), "function");
    assert.equal(typeof locate("optional"), on ? "function" : "undefined");
    assert.equal(locate("missing"), undefined);
    assert.ok(reads <= 2 * items.length, "review lookups repeatedly scanned the field list");
  }
});

test("search translates repeated labels once per query and respects locale changes", () => {
  const items = Array.from({ length: 100 }, (_, i) => ({
    id: "field-" + i, label: "amount", description: "hint", display: "row-" + i,
  }));
  const categories = [{ id: "rules", label: "group", items }];
  const calls = [];
  let labels = { group: "검사", amount: "금액", hint: "한도" };
  const translate = (key) => {
    calls.push(key);
    return labels[key];
  };
  const matches = searchItems(categories, "검사 금액 한도 ＲＯＷ-９", translate);
  assert.deepEqual(matches.map(({ item }) => item), items.filter((item) => item.display.startsWith("row-9")));
  assert.ok(matches.every(({ category }) => category === categories[0]));
  assert.deepEqual(calls.sort(), ["amount", "group", "hint"]);
  labels = { group: "Rules", amount: "Amount", hint: "Limit" };
  assert.deepEqual(searchItems(categories, "금액", translate), []);
  assert.equal(searchItems(categories, "rules amount limit", translate).length, items.length);
});
