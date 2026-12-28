import z from "@deepseek-ai/schemastery";

export const name = "PACKAGE_NAME";
export const Config = z.object({
  enabled: z.boolean().default(false).volatile(),
  limit: z.number().min(1).max(100).default(10).volatile(),
});
export function apply() {}
