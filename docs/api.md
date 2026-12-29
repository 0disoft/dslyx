# dslyx API · 1.40.0

[Repeatable settings](rows.ko.md) are opt-in. Add a category with `repeat: {rows: "rulesById", order: "ruleOrder"}` for staged editing with stable row keys. Existing 1.0 projects need no changes. Use `editor.target(columnId, rowKey)` for repeated cells. A row removal and a field reset have distinct storage operations.

ES modules, Node 26 for the CLI. Browser modules use the React instance supplied by the DSH shell. The Playground installs a separate React runtime for local use.

## Commands

|Command|Behavior|
|---|---|
|`dslyx create dsh-name --template settings`|Create a private plugin with shared toggle, number, text and select definitions backed by the host Config form. Use `list` or `custom` for temporary UI examples. Pass `--dry-run` to preview.|
|`dslyx add [dir] --feature language`|Plan one feature. Choose check, language, settings, list or custom. Pass `--write` to create missing files. A different file blocks all planned writes. No existing entry points are edited.|
|`dslyx verify <dir> [--strict-surfaces] [--baseline report.json [--stage-changes]] [--previous path] [--replay case.json] [--host executable --run --trust-build [--timeout ms]] [--json]`|Collect [schemaVersion 1 evidence](verify.ko.md) without writes. For generated surfaces, the optional connections stage becomes required with --strict-surfaces. Only explicitly requested hosts contribute runtime evidence. Repeat replay and host options for multiple cases or hosts. Unrequested checks are skipped. Exit priority is 2, 1, 3, 0.|
|`dslyx verify <dir> --baseline before.json [--json]`|Add `--stage-changes` to include per-stage failures under `comparison.evidence.stageChanges` and match replay files regardless of argument order. Compare check diagnostics by relative file, namespace, key, locale, rule and severity. The comparison stage reports counts and positions for both snapshots. It never suppresses failures. Use the same tool version, schema, package identity, check configuration and verification options.|
|`dslyx check [dir] --json`|Read source and locale files without executing the plugin. Inspect errors, warnings, calls, allowed and diagnostics. Dynamic calls may require runtime verification.|
|`dslyx generate [dir] --connect [--rollback] [--apply sha256] [--json]`|Review unified diffs in `patches` and a plan digest in `token`. Supply the digest explicitly to apply the same plan. A blocked plan has no digest. A clean rerun has no patches and a null digest. Keep the connection receipt for a separately reviewed rollback.|
|`dslyx generate [dir] [--rollback] [--write] [--json]`|Preview or apply opt-in multi-surface registration and declarations. Read the ordered instructions in `next` for the apply location, React binding and build requirements. Ambiguous entries require manual review. Rollback removes verified generated outputs. See [surface conventions](generate.ko.md).|
|`dslyx dev <project> --generate [--port 5173]`|Refresh owned surface files on disk before preview builds. Requires dslyx.surfaces and cannot be combined with the field editor.|
|`dslyx dev <settings-directory> --experimental-fields`|Open the experimental local editor for static settings templates. Add, remove and reorder static select options. Comments between entries lock structural edits. Existing repeat columns support built-in field edits with fixed IDs, bindings, conditions, column order and storage roots. Review definition-level storage risks, inherited defaults and presentation changes before downloading a validated patch for dslyx/definition.mjs. Changes stay in memory until refresh.|
|`dslyx replay <case.json> [--json]`|Validate a [format 1 case](replay.ko.md) and its local synthetic fixture before running the settings editor. Exit 1 at the first failed step, 2 on invalid input.|
|`dslyx replay --fingerprint <definition.mjs> [--json]`|Hash the static namespace and categories for the case definition guard.|
|`dslyx schema diff <old> <new> [--json]`|Compare project directories or exported category definitions. Read status, counts, changes and review. High-risk changes exit 1. [Scope and rollback](schema-diff.ko.md).|
|`dslyx compat <dir> [--host executable] [--run --trust-build] [--timeout ms] [--json]`|Compare static contracts. Repeat --host for multiple versions. Explicit execution runs trusted code in temporary profiles. [Compatibility reports](compat.ko.md).|
|`dslyx inspect [dir] --json`|Trace local ESM imports, slot registrations and translation definitions. Review unresolved references even on exit 0. [Report fields and limits](inspect.ko.md).|
|`dslyx doctor [dir]`|Inspect settings wiring and distinguish demo controls from verified static connections.|
|`dslyx update [dir] [--restore ID]`|Preview a vendor update or restoration. Use [`--explain`](update.ko.md) alone or with `--json` for read-only module and select impact. Pass `--write` to apply it with a backup. A partial update of an unverifiable persistent vendor set is blocked with exit 1.|
|`dslyx check [dir] --playground [--locale en]`|Run trusted code in a local preview and correlate lookups with static results. Exit status follows the static findings.|
|`dslyx visual [dir] [--full]`|Check a trusted settings project. Pass `--replay case.json` to compare a [synthetic case](replay.ko.md) with browser interactions. This mode excludes `--case` and `--full` and emits no screenshots. Replay a standard case with `--case ID` or save failure evidence with `--out dir`.|
|`dslyx dev [entry.jsx or project directory] --port 5173`|Start the loopback Playground. Open a trusted JSX component or [select a template or generated project screen](playground.ko.md). Stop with Ctrl+C.|

The Playground [save diagnostics tab](playground.ko.md#save-trace) is opt-in. The exported JSON array contains `seq`, `ms`, `kind` and `observed`. Request rows add `request`, `requested`, `target` and `op`. Result rows include the request number, requested revision and `result`. Editor rows add `state`. Targets are numeric aliases local to the recording. No public editor or adapter API changes are required.

All commands except dev accept `--json`. Exit 0 means success with possible warnings, 1 indicates a conflict, a missing connection, a visual failure or a confirmed check error. Exit 2 indicates invalid input or an execution error. In verify, exit 3 means required evidence remains inconclusive.

For a recognized mount import with a readable module, doctor JSON includes optional `template` evidence. `file` identifies the entry and `record` is `matched`, `absent` or `invalid`. When available, `generation` identifies a matching source layout and `kind` distinguishes demo and persistent templates. A `reason` explains an inconclusive match. Use the top-level `status` and `storage` for the wiring decision. A matching record alone cannot establish connectivity. See [diagnostic details](doctor.ko.md).

## Existing integer settings

```js
import { planInteger } from "dslyx/integer";

const plan = planInteger(
  { id: "previewDays", type: "number", integer: true, min: 1, max: 30, default: 7 },
  "schemastery-volatile",
);
```

Pass exactly these six plain data properties. Use a simple field identifier and inclusive safe integer bounds containing the default. A ready plan provides TypeScript `source` and a host `schema` expression for review. The helper does not edit files or execute snippets. A review result includes only `status` and `reason`.

- `schemastery-volatile` emits const enums `Setting` and `Limits` and uses the host's `Schema` binding. Check that your compiler inlines the constants before relying on a fixed client module list. Negative lower bounds require review because step validation subtracts the lower bound.
- `zod-optional` emits `field` and uses Zod 4's `z.int()` with inclusive limits. The default belongs to the UI. Omitted document keys stay absent.

These policies differ on missing and null inputs. Select the one already used by the project. Custom transforms, coercion and extra constraints require manual review. See the [worked examples](integer.ko.md).

## Incremental generation

Create one generator per project in a persistent Node build. The directory is resolved when the generator is created. Use the synchronous call before each rebuild.

```js
import { createGenerator } from "dslyx/generate";

const generator = createGenerator("./dsh-example");
function beforeRebuild() {
  const plan = generator.run({ write: true });
  if (plan.blocked) throw new Error("Review conflicting surface outputs");
  return generator.watch();
}
```

`run()` defaults to a dry run and returns the usual generation plan. Invalid declarations or duplicate registrations throw. Only `write: true` updates owned outputs. Handle blocked plans before bundling. This API does not apply connection patches or remove them.

`watch()` returns fresh arrays of absolute `watchFiles` and `watchDirs` for the last attempt. Refresh subscriptions after every call, including errors, so that corrections trigger another build. It does not start a watcher. Releasing the generator drops its in-memory cache.

## Browser modules

- `dslyx/i18n` exports `languages`, `common` and `createI18n({ pluginId, host, messages })`. Use a stable ID, the locale service and dictionaries keyed by language. Call `t(id, params)`, `setLanguage(id)` or `setLanguage("auto")`. Read `getSnapshot()` and unsubscribe with the function returned by `subscribe(listener)`. Use `ctx.effect(() => store.dispose)` to release the store.
- `dslyx/pages` exports `definePages(pages)`, `visibleCategories(page, flags)`, `searchItems(categories, query, translate)` and `moveIndex(key, index, count)`. Invalid IDs or duplicate item IDs on one page throw. Each page has an ID, label and categories with their own IDs, labels and items.
- `renderSelect(React, props)` from `dslyx/react` returns a controlled native select. `SelectProps` takes a string value (null or undefined for absence), readonly options with unique string values and localized labels, and an `onChange(next: string)` callback. Provide an aria-label or an id linked to a label. Optional props include disabled, className, aria-invalid and aria-describedby. Unknown values are shown as disabled entries. An empty string can be a real choice. No editor, language store, persistence or stylesheet is required.
- `dslyx/react` provides three factories taking React. `createLanguageUI` returns LanguagePicker and useLanguage. `createSettingsUI` returns SettingsPage and registerPages. `createFormUI` returns Field, Review and useEditor. Pass the same store to controls and their containing page.
- Generated settings support the opt-in [row rendering experiment](row-performance.ko.md). The final options argument to `persistent` accepts `experimentalRows: true` for built-in controls only. Passing a render callback keeps full rendering. No storage or editor contracts change.
- `dslyx/settings` exports `createEditor({ form, fields, mode })`. Each item has a screen ID and a binding with a key, optional fixed row and literal path. Use `hostForm(namespace, ctx.configForms.get(namespace))` or `callbackForm(namespace, initial, write)`. A callback takes one request containing revision and operations with target, path and operation. Return an outcome and the authoritative snapshot. Dispose on teardown.
- Obtain `target = editor.target(screenId)`. Pass it to Field and use `editor.read(target)`, `editor.set(target, value)` and `editor.unset(target)`. The staged save promise resolves to `"applied"`, `"refused"` or `"unknown"`. Compare explicitly. Keep drafts on unknown outcomes and reconcile with a fresh read. Use `editor.rebase(reviewedSnapshot, decisions)` with one explicit `{target, action: "keep" | "discard"}` per reviewed change. Submit separately.
- The 1.37 Review UI preserves equivalent choices across duplicate notifications. Approval still requires fresh items. Use `snapshot.review` on addressed conflicts. Pass the exact snapshot and one `{item, action: "keep" | "discard"}` per original item to `editor.resolveReview(snapshot, decisions)`. Ask for explicit choices when `required`, allow keep only when `canKeep`, and discard children when discarding their parent insert. A false result leaves the draft unresolved. A true result only updates the draft. Call save separately. Set `conflictReview={false}` on Review to use the earlier flow. See [decision table](conflicts.ko.md).
- In 1.3, opt in with `restorable: true` on non-sensitive scalar fields or on repeat groups for order only. The new settings template opts in enabled and limit. Exclude sensitive inputs with `secret: true` or `masked: true`. Use the latest `snapshot.restores` entries with `changed === false`. Call `editor.stageRestore(snapshot, item.id)` with no other drafts. If true, review the inverse and save separately. The last confirmed batch lives only in the editor until replaced or disposed. See [restore](restore.ko.md).
- Flat integrations can bridge `flatCallbackForm(initial, oldWrite)` with `adaptFlatForm(namespace, form)`. The legacy `createFlatEditor` is for isolated single-key clients only. Never send nested paths to a flat callback. See [migration](migration-1.ko.md).
- `dslyx/host` exports `registerSurfaces(ctx, { id, label, settings, sidebar, composer })` and `listen(ctx, target, type, callback)`. Supply at least one surface. The context owns cleanup.
- `dslyx/tsdown` exports `clientDeps` for browser builds. Merge the bundle rules into the client config while retaining the DSH loader wrapper.

The settings template uses a [shared definition](../templates/definition.mjs) for newly generated settings projects. The previous RC3 archive retains its original two-field template. See the [generated settings adapter](../templates/persistent.mjs), [host schema](../templates/config.mjs) and [integration guide](integration.ko.md).

Static registration paths may include multiple wrapper calls and literal table rows pointing to the same registration line. Compare slot names and IDs and check unresolved paths in [inspect](inspect.ko.md).

## TypeScript consumers

All eight public entry points include ESM declarations. Use NodeNext or Bundler resolution. Supply React 19 types when consuming the React adapter. Run `npm run typecheck` in the checkout to check the JavaScript implementation and a strict [consumer](../tests/consumer.mts). The archive test compiles that consumer again against the installed package.

Use TypeScript 5.4 or later for `dslyx/host` and generated surface declarations. `mountSurfaces(ctx, React)` infers the slot component result from `React.createElement`. For direct registration, `SlotContext<Result>` lets a host specify its accepted callback result, such as `React.ReactNode`. The unparameterized context still accepts `unknown`. See [regeneration instructions](generate.ko.md).

For cross-tab error navigation, pass `actions: ({ locate }) => React.createElement(Review, { editor, store, locate })`. The action targets the corresponding visible item by stable ID. Hidden items keep their draft. If another writer changes a queued field while a save is pending, review the new revision before rebasing.
