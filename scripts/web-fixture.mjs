import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

export async function fixture(dir, id, entry = "fixtures/languages/client.js") {
  const dest = join(dir, id);
  mkdirSync(dest);
  const pkg = JSON.parse(readFileSync("fixtures/settings/package.json"));
  pkg.name = id;
  writeFileSync(join(dest, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(dest, "index.js"), 'export const name = "' + id + '"; export function apply() {}');
  writeFileSync(
    join(dest, "cordis.patch.yml"),
    "- insert:\n    - id: " + id + "\n      name: " + id + "\n",
  );
  const { metafile } = await build({
    metafile: true,
    loader: { ".css": "text" },
    entryPoints: [entry],
    bundle: true,
    define: { PLUGIN_ID: JSON.stringify(id) },
    outfile: join(dest, "client.js"),
  });
  if (Object.keys(metafile.inputs).some((path) => /node_modules\/react(?:-dom)?\//.test(path)))
    throw Error("Fixture bundled a second copy of React");
  return dest;
}
