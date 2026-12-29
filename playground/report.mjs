import { browserEngine } from "./browser.mjs";
import { relative, extname } from "node:path";
import ts from "typescript";
import { extract } from "../src/extract.mjs";
import { languages } from "../src/messages.mjs";
import { encode, parseState } from "./state.mjs";
import { serve } from "./server.mjs";

function groupBy(rows, identify) {
  const groups = new Map();
  for (const row of rows) {
    const key = identify(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

function instrument(root) {
  const sites = [],
    labels = [],
    sources = new Map();
  const marked = new WeakSet();
  const { records } = extract(root, ({ file, line, column, key }, node) => {
    const index = sites.length;
    sites.push({ file, line, column, key: key ?? null });
    labels.push(node ? null : key);
    if (!node) return;
    const source = node.getSourceFile();
    if (!sources.has(file)) sources.set(file, { text: source.text, edits: [] });
    const { edits } = sources.get(file);
    const fn = node.expression;
    edits.push([fn.getStart(), `globalThis.__dslyxAt(${index},`], [fn.end, ")"]);
    // Mark only a direct text child of a native JSX element. A lookup alone does not prove visibility.
    const expr = node.parent;
    if (ts.isJsxExpression(expr) && ts.isJsxElement(expr.parent)) {
      const tag = expr.parent.openingElement.tagName;
      if (/^[a-z][a-z0-9-]*$/.test(tag.getText())) {
        const marker = marked.has(tag) ? "" : ' data-dslyx-traced=""';
        marked.add(tag);
        edits.push([tag.end, marker + ` data-dslyx-site-${index}=""`]);
      }
    }
  });
  const keys = [...new Set(records.flatMap((r) => r.entries.map((e) => e.key)))];
  const unique = new Map();
  labels.forEach((key, index) => {
    if (key !== null) unique.set(key, unique.has(key) ? -1 : index);
  });
  const config = { keys, labels: labels.map((key, index) => (unique.get(key) === index ? key : null)) };
  const plugin = {
    name: "lookup-sites",
    setup(builder) {
      builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path }) => {
        const source = sources.get(relative(root, path).replaceAll("\\", "/"));
        if (!source) return;
        if (source.edits.length) {
          // Work from the end so insertions at the same offset keep their original precedence.
          let end = source.text.length;
          const parts = [];
          for (const [at, insert] of source.edits.sort(([a], [b]) => b - a)) {
            parts.push(source.text.slice(at, end), insert);
            end = at;
          }
          parts.push(source.text.slice(0, end));
          source.text = parts.reverse().join("");
          source.edits.length = 0;
        }
        return { contents: source.text, loader: extname(path).slice(1).replace(/^[cm]/, "") };
      });
    },
  };
  return { sites, config, plugin };
}

export async function report(root, diagnostics, locale = "en") {
  if (!languages.some((l) => l.id === locale)) throw Error("Unsupported --locale");
  const engine = browserEngine();
  const trace = instrument(root);
  const state = parseState("locale=" + locale, true);
  const hash = "#" + encode(state);
  const server = await serve({ entry: root, port: 0, trace });
  let browser;
  try {
    browser = await engine.launch({ channel: "chrome" });
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", (r) =>
      r.request().url().startsWith(server.url) ? r.continue() : r.abort(),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(server.url + hash);
    const panel = page
      .frameLocator("iframe")
      .locator(server.screen === "main" ? "[data-dslyx-main]" : ".dslyx-page");
    await panel.waitFor({ state: "attached" });
    const rows = await panel.evaluate(
      async (_, keys) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const rows = globalThis.__dslyxLookups();
        const pending = new Set(rows.map((row) => "data-dslyx-site-" + row.site));
        const visible = new Map();
        for (const node of document.querySelectorAll("[data-dslyx-traced]")) {
          if (!pending.size) break;
          for (const name of node.getAttributeNames()) {
            if (!pending.has(name)) continue;
            if (!node.getClientRects().length ||
                !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) break;
            visible.set(name, node);
            pending.delete(name);
          }
        }
        return rows.map((row) => {
          const el = visible.get("data-dslyx-site-" + row.site);
          return {
            ...row,
            element: el?.localName ?? null,
            showsKey: el && keys[row.site] ? el.textContent.trim() === keys[row.site] : null,
          };
        });
      },
      trace.sites.map((site) => site.key),
    );
    const bySite = groupBy(rows, (row) => row.site);
    const location = ({ file, line, column }) => JSON.stringify([file, line, column]);
    const byLocation = groupBy(
      diagnostics.filter((d) => !d.locale || d.locale === locale),
      location,
    );
    const lookups = trace.sites.flatMap((site, index) => {
      const at = byLocation.get(location(site)) ?? [];
      const base = { ...site, dynamic: site.key === null, diagnostics: at.map((d) => d.code) };
      const hits = bySite.get(index) ?? [];
      if (!hits.length) return [{ ...base, status: "unverified" }];
      return hits.map(({ id, language, element, showsKey }) => ({
        ...base,
        key: site.key ?? trace.config.keys[id] ?? null,
        status: !language
          ? "missing"
          : language !== locale
            ? "fallback"
            : base.dynamic
              ? "dynamic"
              : "translated",
        fallback: language && language !== locale ? language : null,
        element,
        showsKey,
      }));
    });
    return { screen: server.screen, state, hash, lookups };
  } finally {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  }
}
