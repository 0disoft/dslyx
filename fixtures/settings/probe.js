function probe(ctx, load) {
  const report = event => window.dispatchEvent(new CustomEvent("dslyx-check", { detail: event }));
  const modules = {};
  for (const id of ["react", "react/jsx-runtime", "react-dom/client",
    "@deepseek-ai/dsh-client-ui-slots", "@deepseek-ai/dsh-client-ui-primitives"]) {
    try { modules[id] = Boolean(load(id)); } catch { modules[id] = false; }
  }
  const form = ctx.configForms.get("ui-settings");
  const api = {};
  for (const [key, object, methods] of [
    ["form", form, ["getSnapshot", "set", "unset", "mutate"]],
    ["locale", ctx.locale, ["register", "addLanguage", "bind"]],
    ["slots", ctx.slots, ["register", "inject"]],
  ]) {
    for (const method of methods) api[key + "." + method] = typeof object[method] === "function";
  }
  let current = false, legacy = false;
  ctx.slots.inject("settings.section", () => { current = true; });
  ctx.slots.inject("settings.plugin.item", () => { legacy = true; });
  let legacyScope = false;
  ctx.inject(["settingsScope"], () => { legacyScope = true; });
  const inspect = () => report({
    type: "slots",
    current,
    legacy,
    legacyScope,
  });
  ctx.effect(() => {
    window.addEventListener("dslyx-inspect", inspect);
    report({ type: "load", modules, api });
    return () => {
      window.removeEventListener("dslyx-inspect", inspect);
      report({ type: "dispose" });
    };
  });
}
