import { listen, registerSurfaces } from "dslyx/host";

window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    return {
      name: PLUGIN_ID,
      inject: ["slots"],
      apply(ctx) {
        const id = PLUGIN_ID;
        let text = "Draft release notes";
        const subscribers = new Set();
        function Editor() {
          const value = React.useSyncExternalStore(
            (notify) => {
              subscribers.add(notify);
              return () => subscribers.delete(notify);
            },
            () => text,
          );
          return h(
            "section",
            { "aria-label": "Prompt editor" },
            h("h2", null, "Prompt editor"),
            h("textarea", {
              "aria-label": "Prompt",
              rows: 5,
              value,
              onChange: (event) => {
                text = event.target.value;
                for (const notify of subscribers) notify();
              },
            }),
          );
        }
        const generation = "generation-0";
        // One revision provides its own manager view to check precedence.
        if (generation === "generation-1") {
          ctx.slots.inject("plugins.row.config", () =>
            ctx.slots.register({ name: "plugins.row.config", key: id + "#" + id }, ({ view }) =>
              view === "page" ? h("p", null, "Dedicated row settings") : null,
            ),
          );
        }
        registerSurfaces(ctx, {
          id,
          label: "Drafts",
          order: 23,
          settings: Editor,
          sidebar: { icon: () => h("span", null, "✎"), view: Editor },
        });
        listen(ctx, window, "dslyx-ping", () =>
          window.dispatchEvent(new CustomEvent("dslyx-pong", { detail: id })),
        );
        ctx.effect(() => {
          window.dispatchEvent(new CustomEvent("dslyx-load", { detail: [id, generation] }));
          return () => window.dispatchEvent(new CustomEvent("dslyx-dispose", { detail: id }));
        });
      },
    };
  },
});
