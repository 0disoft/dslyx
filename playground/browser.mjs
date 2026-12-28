import { createRequire } from "node:module";
export function browserEngine() {
  try {
    return createRequire(import.meta.url)("playwright-core").chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    throw Error("Install playwright-core alongside dslyx and install Chrome to run browser checks.");
  }
}
