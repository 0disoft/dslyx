import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { featureFiles } from "../../src/scaffold.mjs";

// The diagnostic build times the source paths separately. The acceptance run
// bundles the actual generated vendor file without source instrumentation.
export async function benchBuild(standard, phases) {
  const vendor =
    standard && !phases && (await featureFiles("settings", true))["dslyx/vendor/settings.mjs"];
  return (
    await build({
      entryPoints: ["scripts/pilot/bench-screen.mjs"],
      bundle: true,
      minify: true,
      write: false,
      plugins: [
        {
          name: "row-benchmark",
          setup(builder) {
            if (vendor)
              builder.onLoad({ filter: /\/src\/starter\.mjs$/ }, () => ({ contents: vendor }));
            if (!phases) return;
            builder.onLoad({ filter: /\/src\/(addressed|settings)\.mjs$/ }, ({ path }) => {
              const source = readFileSync(path, "utf8");
              const [name, start, end] = path.endsWith("addressed.mjs")
                ? ["snapshot", "const valid = !rows", "return projected;"]
                : ["plan", "reviewPlan =", "const restores = history"];
              if (!source.includes(start) || !source.includes(end))
                throw Error("Missing timer: " + name);
              return {
                contents: source
                  .replace(start, "const tick = performance.now(); " + start)
                  .replace(end, `window.phases.${name} += performance.now() - tick; ` + end),
              };
            });
          },
        },
      ],
    })
  ).outputFiles[0].text;
}
