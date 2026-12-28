import { test } from "node:test";
import assert from "node:assert/strict";
import { registerSurfaces, listen } from "dslyx/host";
import { clientDeps } from "dslyx/tsdown";

function context() {
  const registered = new Map();
  const cleanup = [];
  const slots = {
    inject(name, fn) {
      cleanup.push(fn());
    },
    register(spec, component) {
      assert.equal(registered.has(spec.name), false);
      registered.set(spec.name, { spec, component });
      return () => registered.delete(spec.name);
    },
  };
  return {
    slots,
    registered,
    effect: (fn) => cleanup.push(fn()),
    dispose: () => cleanup.reverse().forEach((fn) => fn()),
  };
}
const component = () => null;
test("each optional surface registers only its own slots", () => {
  for (const [options, keys] of [
    [{ settings: component }, ["settings.section"]],
    [{ sidebar: { icon: component, view: component } }, ["sidebar.panellist", "main"]],
    [{ composer: component }, ["conversation.input.right"]],
  ]) {
    const ctx = context();
    registerSurfaces(ctx, { id: "test", ...options });
    assert.deepEqual([...ctx.registered.keys()], keys);
    for (const { spec } of ctx.registered.values()) assert.equal(spec.id ?? spec.key, "test");
    ctx.dispose();
    assert.equal(ctx.registered.size, 0);
  }
});
test("the settings and sidebar projections share the same view and resolve live labels", () => {
  const ctx = context();
  let label = "Inbox";
  registerSurfaces(ctx, {
    id: "example",
    order: 23,
    label: () => label,
    settings: component,
    sidebar: { icon: () => null, view: component },
  });
  const settings = ctx.registered.get("settings.section");
  assert.equal(settings.component, ctx.registered.get("main").component);
  assert.equal(settings.spec.label(), "Inbox");
  label = "받은 편지함";
  assert.equal(ctx.registered.get("sidebar.panellist").spec.label(), label);
  assert.equal(settings.spec.order, 23);
});
test("invalid options fail before registering any slots", () => {
  const ctx = context();
  for (const options of [
    { id: "" },
    { id: "one" },
    { id: "two", settings: component, sidebar: { icon: component } },
  ]) {
    assert.throws(() => registerSurfaces(ctx, options), TypeError);
    assert.equal(ctx.registered.size, 0);
  }
});
test("event handlers are detached on disposal and do not accumulate across reloads", () => {
  const target = new EventTarget();
  let calls = 0;
  for (let n = 1; n <= 11; n++) {
    const ctx = context();
    listen(ctx, target, "ping", () => calls++);
    target.dispatchEvent(new Event("ping"));
    assert.equal(calls, n);
    ctx.dispose();
    target.dispatchEvent(new Event("ping"));
    assert.equal(calls, n);
  }
});
test("tsdown includes local adapters but leaves the shell runtimes external", () => {
  for (const name of [
    "react",
    "react-dom",
    "react/jsx-runtime",
    "react-dom/client",
    "react/jsx-dev-runtime",
  ])
    assert.ok(clientDeps.neverBundle.some((rule) => rule.test(name)));
  for (const name of ["dslyx/host", "dslyx/i18n", "dslyx/react"])
    assert.ok(clientDeps.alwaysBundle.some((rule) => rule.test(name)));
  assert.equal(clientDeps.neverBundle[0].test("reactive"), false);
  assert.equal(clientDeps.alwaysBundle[0].test("dslyx-other"), false);
});
