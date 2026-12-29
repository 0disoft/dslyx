import { context } from "esbuild";
import { catalog, catalogPlugin, refreshSurfaces } from "./catalog.mjs";
import { digest } from "../src/ownership.mjs";
import { statSync } from "node:fs";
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

export async function serve({
  entry = undefined,
  port = 5173,
  trace = undefined,
  fields = false,
  replay = false,
  generate = false,
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid --port");
  const project = entry && statSync(resolve(entry)).isDirectory() ? resolve(entry) : null;
  if (fields && !project)
    throw Error("--experimental-fields requires a settings project directory");
  if (generate && (!project || fields))
    throw Error("--generate requires a surface project directory without --experimental-fields.");
  const generator = generate
    ? (await import("../src/generator.mjs")).createGenerator(project)
    : null;
  if (generator) refreshSurfaces(generator);
  const editor = fields ? await import("./field-editor.mjs") : null;
  const info = project && !fields ? catalog(project) : null;
  const name = info?.name;
  const kit = info?.rows[0]?.source === "kit";
  const streams = new Set();
  let files = new Map(),
    revision = 0,
    issue = "";
  const send = (res) => res.write("data: " + JSON.stringify({ revision, issue }) + "\n\n");
  let finishInitial;
  const firstBuild = new Promise((resolve) => {
    finishInitial = resolve;
  });
  const build = await context({
    absWorkingDir: here,
    entryPoints: fields ? ["fields.jsx"] : ["shell.jsx", "preview.jsx"],
    outdir: "out",
    write: false,
    bundle: true,
    jsx: "automatic",
    logLevel: "silent",
    define: {
      "process.env.NODE_ENV": '"production"',
      CUSTOM: JSON.stringify(name || (entry ? basename(entry) : "")),
      DSLYX_TRACE: JSON.stringify(trace?.config ?? null),
      DSLYX_SCOPE: JSON.stringify(project ? digest(project) : ""),
      DSLYX_REPLAY: JSON.stringify(replay),
      DSLYX_PROJECT: JSON.stringify(Boolean(project)),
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
      ...(info
        ? {
            "local-example": resolve(here, "kit.jsx"),
            "project-settings": info.files.settings,
            "project-definition": info.files.definition,
          }
        : { "local-example": entry ? resolve(entry) : resolve(here, "empty.mjs") }),
    },
    plugins: [
      catalogPlugin(project, here, generator),
      ...(trace ? [trace.plugin] : []),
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
                  ([path, bytes]) =>
                    !files.has(path) || !Buffer.from(bytes).equals(files.get(path)),
                )
              ) {
                files = next;
                revision++;
              }
              issue = "";
            }
            for (const res of streams) send(res);
          });
          builder.onEnd(({ errors }) => finishInitial(errors[0]?.text));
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
    // Firefox sends an opaque origin for subresources of the sandboxed preview.
    const previewAsset =
      req.method === "GET" &&
      req.headers.origin === "null" &&
      req.headers["sec-fetch-mode"] === "no-cors" &&
      ((req.url === "/preview.js" && req.headers["sec-fetch-dest"] === "script") ||
        (req.url === "/preview.css" && req.headers["sec-fetch-dest"] === "style"));
    const edit = editor && req.url === "/fields.json";
    const patch =
      edit &&
      req.method === "POST" &&
      req.headers.origin === "http://" + host &&
      req.headers["content-type"] === "application/json";
    if (
      req.headers.host !== host ||
      (req.method !== "GET" && !patch) ||
      (req.headers.origin && req.headers.origin !== "http://" + host && !previewAsset)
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
    if (edit) {
      void editor.respondFields(project, req, res);
      return;
    }
    if (path === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      streams.add(res);
      send(res);
      res.on("close", () => streams.delete(res));
      return;
    }
    if (path === "/" && !revision) {
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(
          '<!doctype html><html lang="ko"><meta charset="utf-8"><title>dslyx Playground</title><h1>빌드 오류를 수정하면 자동으로 다시 엽니다.</h1><pre role="alert"></pre><script src="/wait.js"></script></html>',
        );
      return;
    }
    if (path === "/wait.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" }).end(`
        new EventSource("/events").onmessage = ({data}) => {
          const {issue,revision}=JSON.parse(data);
          if(revision) location.reload();
          else document.querySelector("pre").textContent=issue;
        };`);
      return;
    }
    if (path === "/" || (frame && !fields)) {
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(html(fields ? "fields" : frame ? "preview" : "shell"));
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
    if (server.listening) {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    }
    await build.dispose();
  }
  try {
    // watch starts the initial build. Wait for assets or a recoverable compiler diagnostic.
    await build.watch();
    const failure = await firstBuild;
    if (failure !== undefined && !issue) throw Error(failure);
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    return { url: "http://" + address() + "/", close, screen: kit ? "main" : "settings.section" };
  } catch (error) {
    await close();
    throw error;
  }
}
