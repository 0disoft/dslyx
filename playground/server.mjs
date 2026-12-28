import { context } from "esbuild";
import { createServer } from "node:http";
import { resolve, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
function html(name) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>dslyx Playground</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/${name}.css"></head><body style="margin:0"><div id="app"></div><script src="/${name}.js"></script></body></html>`;
}

export async function serve({ entry = undefined, port = 5173 } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid --port");
  const streams = new Set();
  let files = new Map(),
    revision = 0,
    issue = "";
  const send = (res) => res.write("data: " + JSON.stringify({ revision, issue }) + "\n\n");
  const build = await context({
    absWorkingDir: here,
    entryPoints: ["shell.jsx", "preview.jsx"],
    outdir: "out",
    write: false,
    bundle: true,
    jsx: "automatic",
    logLevel: "silent",
    define: {
      "process.env.NODE_ENV": '"production"',
      CUSTOM: JSON.stringify(entry ? basename(entry) : ""),
    },
    alias: {
      ...Object.fromEntries(
        ["react", "i18n", "pages", "settings", "host"].map((name) => [
          "dslyx/" + name,
          require.resolve("dslyx/" + name),
        ]),
      ),
      react: dirname(require.resolve("react/package.json")),
      "react-dom": dirname(require.resolve("react-dom/package.json")),
      ...(entry ? { "local-example": resolve(entry) } : { "local-example": resolve(here, "empty.mjs") }),
    },
    plugins: [
      {
        name: "preview",
        setup(builder) {
          builder.onEnd((result) => {
            if (result.errors.length) {
              issue = result.errors
                .map((e) => [e.location?.file, e.location?.line, e.text].filter(Boolean).join(" "))
                .join("\n");
            } else {
              const next = new Map(
                result.outputFiles.map((file) => ["/" + basename(file.path), file.contents]),
              );
              // esbuild may rebuild when watched directories change even if
              // the emitted assets are identical. Preserve the live draft.
              if (
                files.size !== next.size ||
                [...next].some(
                  ([path, bytes]) => !files.has(path) || !Buffer.from(bytes).equals(files.get(path)),
                )
              ) {
                files = next;
                revision++;
              }
              issue = "";
            }
            for (const res of streams) send(res);
          });
        },
      },
    ],
  });
  function address() {
    const bound = server.address();
    if (!bound || typeof bound === "string") throw Error("Missing Playground TCP address");
    return "127.0.0.1:" + bound.port;
  }
  const server = createServer((req, res) => {
    const host = address();
    if (
      req.headers.host !== host ||
      req.method !== "GET" ||
      (req.headers.origin && req.headers.origin !== "http://" + host)
    ) {
      res.writeHead(403).end();
      return;
    }
    const path = req.url.split("?")[0];
    const frame = path === "/preview";
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; " +
        (frame
          ? "frame-ancestors 'self'; connect-src 'none'; sandbox allow-scripts"
          : "frame-ancestors 'none'; frame-src 'self'; connect-src 'self'"),
    );
    if (path === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      streams.add(res);
      send(res);
      res.on("close", () => streams.delete(res));
      return;
    }
    if (path === "/" || frame) {
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(html(frame ? "preview" : "shell"));
      return;
    }
    if (!files.has(path)) {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, { "Content-Type": path.endsWith(".css") ? "text/css" : "text/javascript" })
      .end(files.get(path));
  });
  async function close() {
    for (const res of streams) res.end();
    if (server.listening) server.close();
    await build.dispose();
  }
  try {
    await build.rebuild();
    await build.watch();
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    return { url: "http://" + address() + "/", close };
  } catch (error) {
    await close();
    throw error;
  }
}
