type Surface<Result> = () => Result;
export interface SlotContext<Result = unknown> {
  slots: {
    inject(name: string, register: () => () => void): unknown;
    register: (options: { name: string }, component: Surface<Result>) => () => void;
  };
}
export declare function registerSurfaces<Result = unknown>(
  ctx: SlotContext<Result>,
  options: {
    id: string;
    label?: string | (() => string);
    order?: number;
    settings?: Surface<NoInfer<Result>>;
    sidebar?: { icon: Surface<NoInfer<Result>>; view: Surface<NoInfer<Result>> };
    composer?: Surface<NoInfer<Result>>;
  },
): void;
export declare function listen(
  ctx: { effect(setup: () => () => void): unknown },
  target: EventTarget,
  type: string,
  callback: EventListener,
): void;
