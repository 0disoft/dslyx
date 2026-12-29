// This function is serialized into the temporary browser bundle only.
export function loadWithProbe(spec) {
  const original = spec.factory;
  return window.__ModuleLoader__.load({
    ...spec,
    factory(require) {
      const plugin = original(require);
      const React = require("react");
      const log = (window.__dslyxCompat ??= { loads: 0, disposals: 0, items: [], errors: [] });
      return {
        ...plugin,
        apply(ctx, ...args) {
          const generation = ++log.loads;
          ctx.effect(() => () => {
            log.disposals++;
          });
          const slots = ctx.slots;
          const proxy = new Proxy(slots, {
            get(target, key) {
              if (key !== "register") return target[key];
              return (options, View) => {
                const slot = options.name,
                  id = slot === "main" ? options.key : options.id;
                if (
                  ![
                    "main",
                    "settings.section",
                    "sidebar.panellist",
                    "conversation.input.right",
                  ].includes(slot)
                )
                  return target.register(options, View);
                const index = log.items.length;
                const item = {
                  slot,
                  id,
                  generation,
                  index,
                  label: () =>
                    typeof options.label === "function" ? options.label() : options.label,
                  count: () =>
                    slots
                      .entries(slot)
                      .filter((e) => (slot === "main" ? e.options.key : e.options.id) === id)
                      .length,
                };
                log.items.push(item);
                function Observed(props) {
                  return React.createElement(
                    "span",
                    { "data-dslyx-observe": index, style: { display: "contents" } },
                    React.createElement(View, props),
                  );
                }
                return target.register(options, Observed);
              };
            },
          });
          const wrapped = new Proxy(ctx, {
            get(target, key) {
              if (key === "slots") return proxy;
              if (key === "effect")
                return (setup, ...rest) =>
                  target.effect(
                    () => {
                      const release = setup();
                      if (typeof release !== "function") return release;
                      return (...params) => {
                        try {
                          return release(...params);
                        } catch (error) {
                          log.errors.push("dispose");
                          throw error;
                        }
                      };
                    },
                    ...rest,
                  );
              return target[key];
            },
          });
          return plugin.apply(wrapped, ...args);
        },
      };
    },
  });
}
