// Keep service and slot lifetimes on the caller's Cordis context.
export function registerSurfaces(ctx, { id, label, order = 90, settings, sidebar, composer }) {
  if (typeof id !== "string" || !id.trim()) throw TypeError("Expected a plugin id");
  if (!settings && !sidebar && !composer) throw TypeError("Choose at least one surface");
  const describe = typeof label === "function" ? label : () => label ?? id;
  const seats = [];
  if (settings) seats.push(["settings.section", { id, label: describe, order }, settings]);
  if (sidebar) {
    seats.push(["sidebar.panellist", { id, label: describe, order }, sidebar.icon]);
    seats.push(["main", { key: id }, sidebar.view]);
  }
  if (composer) seats.push(["conversation.input.right", { id, order }, composer]);
  for (const [name, , component] of seats) {
    if (typeof component !== "function") throw TypeError("Missing component for " + name);
  }
  for (const [name, metadata, component] of seats) {
    ctx.slots.inject(name, () => ctx.slots.register({ name, ...metadata }, component));
  }
}

export function listen(ctx, target, type, callback) {
  ctx.effect(() => {
    target.addEventListener(type, callback);
    return () => target.removeEventListener(type, callback);
  });
}
