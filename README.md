# dslyx

[Adoption study](docs/study.ko.md) · Run `npm run study` with `init` or `report` from the source checkout. Human trials and platform checks are pending.

[Selective restore](docs/restore.ko.md) lets users review and reverse one confirmed field or order change from the last save. Enable it with `restorable: true` on non-sensitive fields or repeat groups.

[Conflict review](docs/conflicts.ko.md) compares the original, draft and latest values by field and stable row key. Confirm choices first, then apply the remaining changes.

[Repeatable settings](docs/rows.ko.md) are opt-in. Add a category with `repeat: {rows: "rulesById", order: "ruleOrder"}` for staged editing with stable row keys. Existing 1.0 projects need no changes. Use `editor.target(columnId, rowKey)` for repeated cells. A row removal and a field reset have distinct storage operations. The [large-group rendering experiment](docs/row-performance.ko.md) is off by default. Run `npm run bench:rows` to compare the generated runtime with and without reuse.

A toolkit in development for multilingual settings pages in DeepSeek Harness plugins.

Version 1.40.0 is available from this repository under the [MIT License](LICENSE), including dslyx code in generated projects. See [distribution notices](NOTICE.md) and the [changelog](CHANGELOG.md). This source release does not publish a package to npm.

For **dsh-dslyx**, clone this repository, run `npm ci` with Node.js 26, then run `node bin/dslyx.mjs --help`. Set the operator's `cli` to the absolute path of `bin/dslyx.mjs` and keep the checkout intact.

The [nested profile evaluation](docs/scope-pilot.ko.md) runs from the source checkout. Its adapter, browser replay and rendering cache are experimental. Version 1.40.0 still uses namespace, key and optional row addresses. The installed CLI does not accept nested replay files.

[API reference](docs/api.md) · [Agent examples](docs/agent-examples.md) · [Support matrix and recovery guide](docs/release.ko.md) · [License review](NOTICE.md)

**Upgrading from 0.x?** Review the [1.0 migration and rollback guide](docs/migration-1.ko.md) before changing vendor files. Settings use explicit bindings, scoped targets and three save outcomes. The host still receives its native path operations.

## Try the local archive

In an empty project with the trusted archive and Node 26, run the following commands.

```sh
npm init -y
npm install --save-dev --ignore-scripts ./dslyx-1.40.0.tgz
npm exec --offline -- dslyx create dsh-demo --template settings
npm exec --offline -- dslyx check dsh-demo
cd dsh-demo
npm install --ignore-scripts
npm run build
```

For release evidence, run `npm run freeze` in a clean checkout and set `DSLYX_CANDIDATE` and `DSLYX_INTEGRITY` to the printed directory and SHA-512 respectively before running `npm run test:package`. Without that variable, this command builds a separate smoke-test archive. Pass trusted DSH CLI paths after `--` to include host persistence and removal. Find the archive and receipt under `artifacts/release/<version>/<commit-prefix>/<platform>-<arch>-<mode>/`. The `package` run checks the installed CLI, exports, preview assets and generated projects. The `hosts` run also checks the DSH versions listed in the receipt. Set `DSLYX_PREVIOUS` to the original Stage 11 RC3 archive to include the settings upgrade check.

Run `npm run typecheck` and `npm test` from the checkout after installing dependencies. The installed-archive test also checks a strict TypeScript consumer. React adapter users need React 19 types.

## Start a plugin

Run these commands from the checkout with Node 26. Choose `settings` for categories and search, `list` for selectable rows and details, or `custom` for a component with its own layout.

```sh
npm ci --ignore-scripts
node bin/dslyx.mjs create ../dsh-demo --template settings
cd ../dsh-demo
npm install --ignore-scripts
npm run build
```

The starter includes a local browser runtime and uses the shell's React. New settings projects from this checkout use [one definition](docs/definition.ko.md) in `dslyx/definition.mjs` for the host Config and panel. Set defaults, constraints, choices and labels there. Host-only schemas belong in `index.js` and optional renderers in `dslyx/settings.mjs`. The archived Stage 11 RC3 predates this change. The list and custom examples use temporary state.

New settings projects support [editor and CI checks](docs/types.ko.md). Run `npm run typecheck` in the generated folder. Import types such as `Values`, `SettingsEditor` and `MessageKey` from `./dslyx/vendor/contract.mjs`. Changes to the JS definition are picked up without regenerating declarations. The JS build remains independent.

## Adopt one feature

Use [inspect](docs/inspect.ko.md) to trace local ESM registrations and translation keys to their source locations. It reports unresolved references without installing dependencies or executing project code.

For a single integer setting, [planInteger](docs/api.md#existing-integer-settings) generates TypeScript for the host and client while preserving your existing save path. Review the [integration and rollback examples](docs/integer.ko.md) before using the snippets.

Run [doctor](docs/doctor.ko.md) from the dslyx checkout first. It reads source without running project code. Reuse existing settings and sidebar registrations. Review unknown results manually. If the project is ready, preview the file plan before writing it.

```sh
node bin/dslyx.mjs inspect ../dsh-existing --json
node bin/dslyx.mjs doctor ../dsh-existing
node bin/dslyx.mjs add ../dsh-existing --feature settings
node bin/dslyx.mjs add ../dsh-existing --feature settings --write
```

Choose `check`, `language`, `settings`, `list` or `custom`. Conflicts block all planned writes. If a write fails, the CLI attempts to remove files it just created and empty directories it added. Check any reported leftovers before retrying. Existing client code and package metadata stay untouched. For a new panel, import `mount` from the generated module and call `mount(ctx, React, NAME)` inside the client’s `apply`. Supply the slots and locale services and include the settings UI plugin in the client manifest. Run `doctor` again after wiring. A connected demo still needs a save adapter.

[Integration steps and measurements](docs/starters.ko.md) · [Executable create-dsh-kit example](scripts/starters.mjs) · [Natural Korean pilot](docs/pilot.ko.md)

## Verify a project

Save `dslyx verify ../dsh-example --json > before.json` before editing. Run `dslyx verify ../dsh-example --baseline before.json` after editing to see which translation diagnostics changed. Add `--stage-changes` with `--baseline` for [per-stage regression counts](docs/verify.ko.md), including schema risks and replay failures. Existing errors still fail verification. Use the same dslyx version and verification options for both runs.

For generated surfaces, `dslyx verify ../dsh-example --strict-surfaces` checks that the client actually reaches the generated registrations. Without a host this is a source check only. A successful generation plan alone does not establish a connection.

Run `dslyx verify ../dsh-example --json` for a [versioned report](docs/verify.ko.md) with individual command arguments, evidence and locations. The default checks source only. Add `--previous ../old` for schema comparison or `--replay ./case.json` for a mock scenario. Host execution requires an explicit trusted build and executable. Exit codes in priority order are 2 for errors, 1 for failures, 3 for insufficient required evidence and 0 for success.

## Compare settings before an upgrade

Run `dslyx schema diff ../previous/dsh-example ../candidate/dsh-example --json` to compare storage targets, repeat groups, accepted values and inherited defaults. Pass two definition files for a narrower comparison. The command reads source without executing the plugin or changing user data. Exit 1 flags high-risk changes. Check `review` for unresolved expressions and host-only schemas even on exit 0. [Interpret results and rehearse rollback](docs/schema-diff.ko.md)

## Check compatibility with DSH

Run `dslyx compat ../dsh-example --json` to compare static wiring with the pinned web contracts for 0.4.0-alpha.1 and 0.4.0-rc.1. Add `--host /path/to/dsh` to select an installed package. Only add `--run --trust-build` for trusted hosts and builds. Temporary profiles do not sandbox executable code. [Evidence, prerequisites and limitations](docs/compat.ko.md)

## Generate multiple surfaces

For repeated builds in a trusted project with `dslyx.surfaces` enabled, `dslyx dev ../dsh-existing --generate` regenerates owned outputs on disk as you edit. Omit the flag for a preview without regeneration. A long-running Node build can [reuse a generator](docs/api.md#incremental-generation) across rebuilds.

Import only `mountSurfaces` from the generated module when you do not need the catalog. Regenerate and rebuild to omit unused registration branches. The general `dslyx/host` API remains available for dynamic registrations.

After adding your surface files, run `dslyx generate ../dsh-existing --connect` to preview a connection on a supported bundled client. Review the diff, then repeat with `--apply <sha256>` using the displayed digest. Keep `.dslyx/connection.json` for removal. Preview the inverse with `--connect --rollback` and use its own digest to apply it. If the client requires manual review, use the following workflow.

Set `"dslyx": { "surfaces": true }` in the target package.json. Add `surfaces/<id>/settings.tsx`, a `sidebar.tsx` and `main.tsx` pair, or `composer.tsx`. Each file exports a default function. Export a literal `const meta` in every file except main. Settings require an explicit storage namespace.

```sh
dslyx generate ../dsh-existing
dslyx generate ../dsh-existing --write
```

Check the reported apply location, existing React binding and bundling steps before wiring the client once. If the CLI requests manual review, inspect the listed files first. Regenerate after adding, moving or removing files. The ordinary --write mode leaves your entry point and components untouched. [Examples, host React and rollback](docs/generate.ko.md)

## Update generated files

Use `node bin/dslyx.mjs update ../dsh-existing --explain` to see vendor versions, affected controls and manual select sites without writing files. Replace `--explain` with `--write` to replace verified vendor files and save a backup. Keep the feature records in `.dslyx/` with the project. User sources, edited vendor files and untracked legacy files are preserved. Use `update ../dsh-existing --restore BACKUP_ID` to review a restore before adding `--write`. See [ownership, recovery and manual comparison](docs/update.ko.md).

## Preview a settings panel

```sh
npm ci --ignore-scripts
npm run dev
```

Open [the local Playground](http://127.0.0.1:5173/) to try the sample rate table and status summary. Choose a language, width, theme and scenario. Save a preset locally or copy the URL. Replay starts a clean panel.

Drag the right end of the ruler or focus it and use the arrow keys. Hold Shift for 10 px steps. Peak Guard groups providers by their next rate change. Filter by peak start or end, then jump to the next transition. In a narrow preview, select **Peak hours** to show all timelines. In a generated settings project, dots mark unsaved fields and their tabs.

Use `dslyx dev ../dsh-example` with standalone settings, list or custom templates and [generated surfaces](docs/generate.ko.md). If multiple views exist, choose a project screen in the [Playground](docs/playground.ko.md). Language, theme and width preserve the current draft. Switching screens starts a fresh view. Sidebar icons appear with their main view. The composer preview cannot send messages.

To open a trusted settings project, run `npm run dev -- ../dsh-example` or `dslyx dev ../dsh-example`. The Playground loads the project's settings module and field definitions in the preview frame. Changes are saved in memory only. Verify DSH registration, permissions and persistence separately.

For your own trusted React component, run `npm run dev -- ./Preview.jsx --port 5174`. Export the component as default. A changed bundle reloads the page. Identical rebuilds preserve edits. The preview uses synthetic data in an isolated frame. Run `npm run test:playground` to exercise the local workflow in Chrome.

Run `node node_modules/playwright-core/cli.js install chromium firefox --no-shell` after `npm ci --ignore-scripts`, then `npm run test:preview` for the [16 cross-browser preview cases](docs/visual.ko.md#preview-engines). Pass `-- firefox` or `-- chromium` to run one engine.

![Playground with a Korean rate table](docs/playground.png)

[Scenario guide and DSH comparison](docs/playground.ko.md)

### Edit a static settings definition

Run `npm run dev -- ../dsh-example --experimental-fields` to try the [field editor](docs/fields.ko.md). Choose a translation key, specify the binding for each new field and review the impact on stored values, inherited defaults and presentation before downloading the patch. For existing repeat groups, edit built-in column labels, defaults, constraints and choices. Each change applies to every row in that group. The editor never applies changes. Run `npm run test:fields` with Chrome installed to check the patch against a manually edited definition and replay a save.

### Trace a save in the Playground

Open **저장 진단** on a sample or persistent settings preview. Edit a field and apply it. Compare the requested and observed revisions with the editor state. A refused write can be a save error or a conflict. The panel retains the latest 500 events in memory. Export JSON before returning to **미리보기** or switching screens. [Reading a trace](docs/playground.ko.md#save-trace)

## Replay a settings regression

Run `node bin/dslyx.mjs replay docs/replay/08-move-edit.json --json` to add two rows, reorder them and edit the original row. Use `dslyx replay --fingerprint dslyx/definition.mjs` in your own settings project. Each run starts with a fresh editor and mock form. Supply synthetic inputs separately. [Case format and example](docs/replay.ko.md)

## Check a generated settings project

Install `playwright-core` alongside dslyx for browser checks. Run only trusted projects. The CLI uses the installed Playwright Chromium or local Chrome. The default runs three representative cases. CI can opt into all 120 combinations.

```sh
dslyx visual ./dsh-demo
dslyx visual ./dsh-demo --full --json --out ./reports
dslyx visual ./dsh-demo --case fr-320-dark-conflict
dslyx visual ./dsh-demo --replay ./dsh-demo/case.json --json
```

With `--replay`, use a [synthetic settings case](docs/replay.ko.md) matching the project definition. The browser and CLI use independent mock forms. Use row aliases to edit, move and remove repeated rows. The browser checks focus and order after row actions. With the 1.37 settings UI, replay peer writes, conflict decisions and individual last-save restores. Inserting before another row requires standalone replay. The report omits row keys, input values and screenshots.

For the standard visual matrix, failures identify the interaction step and element. Use the case ID to replay keyboard actions, or append the reported hash to the Playground URL to inspect the initial display conditions. With `--out`, reports and failure screenshots go into a new subdirectory. [Scope and setup](docs/visual.ko.md) · [CI Diet pilot](docs/pilot-ci-diet.ko.md)

## Test the sample pages

After installing dependencies, install the full Playwright browser once and run the suite.

```sh
node node_modules/playwright-core/cli.js install chromium --no-shell
npm run test:visual
```

Peak Guard and Breeder each run at three widths in two themes and six languages. Two additional cases use 125% tab zoom in a temporary browser profile. Five deliberately broken examples must trigger the expected findings. A wide table must remain scrollable without widening the page.

Inspect `artifacts/visual/report.json` and the matching PNG files locally or download the `settings-regression` artifact from GitHub Actions. [Test scope and replay instructions in Korean](docs/visual.ko.md)

The separate `artifacts/visual/options.json` records computed native option colors at 100% and 125% zoom. The minimum contrast is 4.5:1. Use `DSLYX_OPTION_DIAGNOSTICS=warn` with `dslyx visual` to report option issues to stderr without failing that check. Native popup rendering still needs desktop verification.
See the [Windows desktop verification guide](docs/windows-desktop.ko.md) for the test bundle, manual evidence and cleanup. Native Windows popup rendering is unverified.

## Connect existing plugins

Bundle `dslyx/host` into the browser entry. Declare the `slots` service in your client injection list. Pass only the surfaces you need.

```js
import { registerSurfaces, listen } from "dslyx/host";

export const inject = ["slots"];
export function apply(ctx) {
  // Editor, Icon, Status and refresh are supplied by your plugin.
  registerSurfaces(ctx, {
    id: "example",
    label: "Example",
    settings: Editor,
    sidebar: { icon: Icon, view: Editor },
    composer: Status,
  });
  listen(ctx, window, "example-refresh", refresh);
}
```

For tsdown, import `clientDeps` from `dslyx/tsdown` and set `deps: clientDeps` on the browser output. Merge any existing external and bundle rules. Retain your ModuleLoader wrapper. React is provided by the shell.

[Host integration guide](docs/integration.ko.md) · [Manual loader](fixtures/integration/manual.js) · [TSX client](fixtures/integration/client.tsx)

## Adopt one native select

Use the React supplied by the host. Provide localized option text and keep the current edit callback.

```js
import { renderSelect } from "dslyx/react";

function currencyPicker(React, value, options, readOnly, edit) {
  return renderSelect(React, {
    id: "currency", "aria-label": "Display currency", disabled: readOnly,
    value, options, onChange: next => edit("currency", next),
  });
}
```

Each option has a unique string `value` and a display `label`. The control emits a string. Your code still owns the draft, reset, focus and save actions. [CI Diet adoption and rollback](docs/pilot-select.ko.md) · [Select adoption and maintenance costs](docs/select-cost.ko.md)

## Edit settings

Declare `configForms` in the client module's injections. Create one editor per settings entry and share it across pages. Use `staged` to review a batch or `immediate` to submit a valid edit as soon as the previous write finishes.

```js
import { createEditor, hostForm } from "dslyx/settings";
import { createFormUI } from "dslyx/react";

// Inside apply(ctx), with the host React and the language store:
const fields = [{ id: "budget", binding: { key: "budget", path: ["budget"] }, label: "Budget", type: "number", min: 100, max: 1000 }];
const editor = createEditor({ form: hostForm("my-entry", ctx.configForms.get("my-entry")), fields, mode: "staged" });
ctx.effect(() => editor.dispose);
const { Field, Review } = createFormUI(React);
const options = () => ({
  renderItem: ({ item, controlId }) =>
    React.createElement(Field, { editor, store, target: editor.target(item.id), controlId }),
  actions: () => React.createElement(Review, { editor, store }),
});
```

Pass `options` to `registerPages` with matching item IDs. [Editor guide](docs/settings.ko.md) · [Mixed Host and callback example](fixtures/editor/client.js)

## Register settings pages

Define pages once in a [dslyx.pages.json](fixtures/pages/dslyx.pages.json) array at the plugin root. Run `dslyx check .` before bundling to reject duplicate IDs. When working from this checkout use `node bin/dslyx.mjs check fixtures/pages`. Code-based definitions can call `definePages` from `dslyx/pages` in a build script.

```js
import { createSettingsUI } from "dslyx/react";
import pages from "./dslyx.pages.json" with { type: "json" };

// In apply(ctx), with the shell React and the plugin store shown below:
const { registerPages } = createSettingsUI(React);
registerPages(ctx, {
  pages, store, version: "v0.1.0",
  options: page => ({
    flags: { debug: false },
    renderItem: ({ controlId }) =>
      React.createElement("input", { type: "checkbox", id: controlId }),
  }),
});
```

The page manages navigation. Your plugin owns field values and actions. See the [working client](fixtures/pages/client.js) and [page guide](docs/pages.ko.md).

## Add a language picker

Bundle the local package with your client. The core has no React dependency. Pass the shell's React instance to the adapter once per client module. Share one store across all settings pages of a plugin.

```js
import { createI18n } from "dslyx/i18n";
import { createLanguageUI } from "dslyx/react";

// Inside a DSH client module factory with access to require:
const React = require("react");
const { LanguagePicker, useLanguage } = createLanguageUI(React);

function apply(ctx) {
  const store = createI18n({
    pluginId: "example-settings",
    host: ctx.locale,
    aliases: { "ko-KR": "ko", "zh-Hans": "zh" },
    messages: { ko: { "common.save": "설정 저장" } },
  });
  ctx.effect(() => store.dispose);
  function Panel() {
    useLanguage(store);
    return React.createElement("section", null,
      React.createElement(LanguagePicker, { store }),
      React.createElement("p", null, store.t("common.save")));
  }
  ctx.slots.inject("settings.section", () => ctx.slots.register({
    name: "settings.section", id: "example-settings", label: () => "Example",
  }, Panel));
}
// Declare inject: ["slots", "locale"] alongside apply in the client module.
```

By default the selection only affects the plugin. To contribute missing language names to the shared host catalog, opt in with `registerLanguages: true`. This never writes the host preference. See the [language guide](docs/languages.ko.md) and [browser fixture](fixtures/languages/client.js).

## Check a plugin

Run from the dslyx checkout with Node 26.

```sh
npm ci --ignore-scripts
npm run check -- /path/to/plugin
node bin/dslyx.mjs check /path/to/plugin --json
```

The package binary is named `dslyx`. The target defaults to the current directory. By default, the checker parses source and JSON without executing the plugin. Exit codes are 0 for no confirmed errors (warnings possible), 1 for translation errors and 2 for invalid input or execution failure. Use the direct Node command for clean JSON in CI.

For trusted projects, `dslyx check ../dsh-demo --playground --locale en --json` also runs the initial settings or dsh-kit main screen in a temporary Playground. Install Chrome and playwright-core alongside the CLI for this option. Inspect `playground.lookups` for missing translations, fallbacks, dynamic calls and unverified paths. The exit status still reflects the static check. Append `playground.hash` to the URL printed by `dslyx dev ../dsh-demo` to replay the display conditions.

[Checker inputs, configuration, limitations and evidence (Korean)](docs/check.ko.md)

## Reproduce the baseline

Use Linux, Node 26, npm 12 and Google Chrome. Commands assume a fresh checkout and access to the npm registry. Each web CLI uses its own fixture lockfile. Run `npm run test:hosts -- pinned` for three consecutive lifecycle checks per host plus registration and cleanup failure controls. Run `npm run test:hosts -- fresh` separately to measure current transitive versions. Both commands use disposable installs and write separate [host reports](docs/compat.ko.md) under `artifacts/hosts/`. A missing timer in a fresh alpha installation leaves its lifecycle unverified.

```sh
npm ci --ignore-scripts
npm test
hosts="$PWD/fixtures/hosts"
npm ci --prefix "$hosts/alpha" --ignore-scripts
npm ci --prefix "$hosts/rc" --ignore-scripts
npm run baseline -- "$hosts/alpha/node_modules/.bin/dsh" "$hosts/rc/node_modules/.bin/dsh"
npm run test:languages -- "$hosts/alpha/node_modules/.bin/dsh" "$hosts/rc/node_modules/.bin/dsh"
npm run test:pages -- "$hosts/alpha/node_modules/.bin/dsh" "$hosts/rc/node_modules/.bin/dsh"
npm run test:settings -- "$hosts/alpha/node_modules/.bin/dsh" "$hosts/rc/node_modules/.bin/dsh"
npm run test:integration -- "$hosts/alpha/node_modules/.bin/dsh" "$hosts/rc/node_modules/.bin/dsh"
npm run test:playground -- "$hosts/alpha/node_modules/.bin/dsh" "$hosts/rc/node_modules/.bin/dsh"
```

You can also pass an existing CLI path such as `"$(command -v dsh)"`. Use only trusted executables. The runner creates temporary profiles under a fresh home directory, starts loopback web servers, opens headless Chrome and removes the profiles on completion. The two CLI installations remain available for subsequent runs.

The negative control is expected to pass the upstream verification command. The checker rejects it in the generated-project integration test. The manual JavaScript fixture holds settings in memory. The host-only fixture records its lifecycle in the scratch directory.

[Stage 1 results](docs/baseline.ko.md) · [Roadmap](docs/roadmap.ko.md)
