import { appendFileSync } from "node:fs";

export const name = "dslyx-host";
export function apply(ctx) {
  const record = event => appendFileSync(process.env.DSLYX_TRACE, event + "\n");
  ctx.effect(() => {
    record("load");
    return () => record("dispose");
  });
}
