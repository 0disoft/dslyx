type Surface = () => unknown;
export interface SlotContext {
  slots: {
    inject(name: string, register: () => () => void): unknown;
    register(options: { name: string }, component: Surface): () => void;
  };
}
export declare function registerSurfaces(
  ctx: SlotContext,
  options: {
    id: string;
    label?: string | (() => string);
    order?: number;
    settings?: Surface;
    sidebar?: { icon: Surface; view: Surface };
    composer?: Surface;
  },
): void;
export declare function listen(
  ctx: { effect(setup: () => () => void): unknown },
  target: EventTarget,
  type: string,
  callback: EventListener,
): void;
