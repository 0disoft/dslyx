import * as React from "react";
import type { SlotComponent } from "@deepseek-ai/dsh-client-ui-slots";
import { registerSurfaces, type SlotContext } from "dslyx/host";
import { mountSurfaces } from "generated/surfaces.mjs";

type Context<C> = {
  slots: {
    inject: (name: string, fn: () => unknown) => void;
    register: (options: Record<string, unknown>, component: C) => () => void;
  };
};
// ChatGPT Connect accepts components, not functions returning arbitrary data.
declare const plugin: Context<React.ComponentType>;
mountSurfaces(plugin, React);
registerSurfaces(plugin, { id: "page", settings: () => React.createElement("p") });

declare const dsh: Context<SlotComponent<{ id: string }>>;
mountSurfaces(dsh, React);
registerSurfaces(dsh, { id: "page", composer: () => React.createElement("span") });

declare const simple: SlotContext;
mountSurfaces(simple, { createElement: () => ({ tag: "test" }) });
registerSurfaces(simple, { id: "page", settings: () => ({ tag: "test" }) });
declare const numeric: SlotContext<number>;
mountSurfaces(numeric, { createElement: () => 12 });
registerSurfaces(numeric, { id: "test", sidebar: { icon: () => 0, view: () => 1 } });

mountSurfaces(plugin, { createElement: () => ({ tag: "invalid" }) }); // reject
mountSurfaces(dsh, { createElement: () => ({ tag: "invalid" }) }); // reject
mountSurfaces(numeric, React); // reject
registerSurfaces(plugin, { id: "bad", settings: () => ({ tag: "invalid" }) }); // reject
registerSurfaces(numeric, { id: "bad", sidebar: { icon: () => 1, view: () => "no" } }); // reject
