import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

function replace(text, marker, replacement) {
  assert.equal(text.split(marker).length, 2, "Unexpected fixture: " + marker);
  return text.replace(marker, () => replacement);
}

export const projects = [
  {
    key: "ci", name: "dsh-ci-diet", pin: "7a3b57780f75f17e909c0667c81f72fb4d557f30",
    entry: "src/client/index.ts", bundle: "client/index.js", adapter: "src/client/select.js",
    files: ["src/shared/currency.ts", "src/client/i18n.ts", "scripts/build-client.mjs"],
    choices: ["auto", "USD", "KRW", "EUR", "CNY", "INR", "JPY"], extra: "XTS",
  },
  {
    key: "nk", name: "dsh-natural-korean", pin: "35cbfaf05165e74d37558f9c622bac479fcb3000",
    entry: "client/panel.js", bundle: "dist/client.js", adapter: "client/select.js",
    files: ["client/preferences.js", "locale/en.json", "locale/ko.json"],
    choices: ["natural", "friendly", "developer", "office", "writing"], extra: "brief",
  },
];

const colors = '{ color: "CanvasText", backgroundColor: "Canvas" }';

function diet(files, project, shared, phase) {
  const [currency, translations, loader] = project.files;
  let entry = files[project.entry];
  if (shared) {
    const start = entry.indexOf('? React.createElement("select", {', entry.indexOf('field.kind === "currency"'));
    const end = entry.indexOf(': field.kind === "rules"', start);
    assert.ok(start > 0 && end > start);
    entry = 'import { renderSelect } from "./select";\n' + entry.slice(0, start) + `? renderSelect(React, {
              id: "ci-diet-" + field.key, className: "ci-diet-input", value: String(currencyChoice),
              disabled: disabled || readOnly, "aria-label": label,
              onChange: value => edit(field.key, value),
              options: CURRENCY_CHOICES.map(code => ({
                value: code, label: code === "auto" ? t("currency.auto") + " · " + displayCurrency(locale) : code,
              })),
            })
        ` + entry.slice(end);
    files[loader] = replace(files[loader], "  modules,", `  modules,
  '  __define("select", function(module, exports, require) {',
  readFileSync(root + "src/client/select.js", "utf8"),
  "  });",`);
  } else {
    entry = replace(entry, "{ key: code, value: code }", "{ key: code, value: code, style: " + colors + " }");
  }
  files[project.entry] = entry;
  if (phase >= 2) {
    // A synthetic test-only currency and conversion constant, never a live rate.
    files[currency] = replace(replace(files[currency], "JPY: 1728700", "JPY: 1728700, XTS: 10000"),
      '"INR", "JPY"]', '"INR", "JPY", "XTS"]');
  }
  if (phase >= 3) {
    files[translations] = replace(replace(files[translations], '"currency.auto": "Automatic"',
      '"currency.auto": "Device default"'), '"currency.auto": "자동"', '"currency.auto": "기기 기본값"');
  }
}

function korean(files, project, shared, phase) {
  const [preferences, en, ko] = project.files;
  let entry = files[project.entry];
  if (shared) {
    const start = entry.indexOf('      select(\n        t("preset"),');
    const end = entry.indexOf('      ...["tone", "length"]', start);
    assert.ok(start > 0 && end > start);
    entry = 'import { renderSelect } from "./select.js";\n' + entry.slice(0, start) + `      h("label", { className: "nk-choice" }, t("preset"),
        renderSelect(React, {
          "aria-label": t("preset"), value: current, onChange: apply,
          options: Object.entries(current ? choices : { "": t("custom"), ...choices })
            .map(([value, label]) => ({ value, label })),
        })),
` + entry.slice(end);
  } else {
    entry = replace(entry, "const select = (title, value, options, set)", "const select = (title, value, options, set, style)");
    entry = replace(entry, 'h("option", { key: k, value: k }, v)', 'h("option", { key: k, value: k, style }, v)');
    entry = replace(entry, "        apply,\n      ),", "        apply,\n        " + colors + ",\n      ),");
  }
  if (phase >= 2) {
    files[preferences] = replace(files[preferences], "};\nexport function matchRecommendation", `  brief: {
    name: "짧은 설명",
    values: { tone: "polite", length: "short", style: "general" },
    example: "내일 오전 10시부터 10분간 점검해요.",
  },
};\nexport function matchRecommendation`);
    entry = replace(entry, "current: shown, select", 'current: shown === "brief" ? "friendly" : shown, select');
  }
  files[project.entry] = entry;
  if (phase >= 3) {
    files[en] = replace(files[en], '"preset": "Style preset"', '"preset": "Writing style"');
    files[ko] = replace(files[ko], '"preset": "추천 문체"', '"preset": "글쓰기 문체"');
  }
}

export async function plan(original, project, method, phase, library) {
  const files = { ...original };
  if (phase === 0 || phase === 5) return files;
  const shared = method === "dslyx";
  (project.key === "ci" ? diet : korean)(files, project, shared, phase);
  if (shared) {
    const result = await build({
      stdin: { contents: 'export { renderSelect } from "dslyx/react";', resolveDir: library },
      write: false, bundle: true, minify: true,
      format: project.key === "ci" ? "cjs" : "esm",
    });
    files[project.adapter] = result.outputFiles[0].text;
    if (project.key === "ci")
      files["src/client/select.d.ts"] = readFileSync(join(library, "src/select.d.mts"), "utf8");
  }
  return files;
}
