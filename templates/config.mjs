import z from "@deepseek-ai/schemastery";
import { categories } from "./dslyx/definition.mjs";
import { createConfig } from "./dslyx/vendor/schema.mjs";

export const name = "PACKAGE_NAME";
// Additional host-only schemas belong here and never enter the browser bundle.
const hostOnly = {};
export const Config = createConfig(z, categories, hostOnly);
export function apply() {}
