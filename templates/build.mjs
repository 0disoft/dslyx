import { build } from "esbuild";
await build({ entryPoints: ["client.mjs"], bundle: true, outfile: "lib/client.js" });
