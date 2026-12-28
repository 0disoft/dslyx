import z from "@deepseek-ai/schemastery";

export const name = "dslyx-editor";
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  tone: z.union(["plain", "formal"]).default("plain").volatile(),
  // Deliberately stricter than the client to exercise a real Host refusal.
  budget: z.number().min(100).max(900).default(280).volatile(),
  note: z.string().default("Original").volatile(),
});
export function apply() {}
