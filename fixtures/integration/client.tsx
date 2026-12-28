import { useSyncExternalStore } from "react";
import { listen, registerSurfaces } from "dslyx/host";
import { NAME } from "../shared/constants.ts";

export const name = NAME;
export const inject = ["slots"];
export function apply(ctx: Parameters<typeof registerSurfaces>[0] & Parameters<typeof listen>[0]) {
  let connected = false;
  const subscribers = new Set<() => void>();
  function subscribe(fn: () => void) {
    subscribers.add(fn);
    return () => {
      subscribers.delete(fn);
    };
  }
  function Status() {
    const active = useSyncExternalStore(subscribe, () => connected);
    return (
      <button
        type="button"
        onClick={() => {
          connected = !connected;
          for (const notify of subscribers) notify();
        }}
      >
        {active ? "Demo connected" : "Demo offline"}
      </button>
    );
  }
  registerSurfaces(ctx, {
    id: NAME,
    label: "Demo connection",
    settings: () => (
      <section aria-label="Connection settings">
        <Status />
      </section>
    ),
    composer: Status,
  });
  listen(ctx, window, "dslyx-ping", () =>
    window.dispatchEvent(new CustomEvent("dslyx-pong", { detail: NAME })),
  );
  ctx.effect(() => {
    window.dispatchEvent(new CustomEvent("dslyx-load", { detail: [NAME, "generation-0"] }));
    return () => window.dispatchEvent(new CustomEvent("dslyx-dispose", { detail: NAME }));
  });
}
