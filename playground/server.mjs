import { context } from "esbuild";
import { readFileSync, statSync } from "node:fs";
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

export async function serve({ entry = undefined, port = 5173, trace = undefined } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid --port");
  const project = entry && statSync(resolve(entry)).isDirectory() ? resolve(entry) : null;
  const kit =
    project &&
    !statSync(resolve(project, "dslyx/definition.mjs"), { throwIfNoEntry: false }) &&
    statSync(resolve(project, "src/client/index.tsx"), { throwIfNoEntry: false })?.isFile();
  let name = "";
  if (project) {
    const meta = JSON.parse(readFileSync(resolve(project, "package.json"), "utf8"));
    if (
      typeof meta.name !== "string" ||
      !meta.name ||
      (!kit &&
        !["settings.mjs", "definition.mjs"].every((file) =>
          statSync(resolve(project, "dslyx", file), { throwIfNoEntry: false })?.isFile(),
        ))
    )
      throw Error(
        "Expected a named project with dslyx/definition.mjs and dslyx/settings.mjs or a dsh-kit src/client/index.tsx entry.",
      );
    name = meta.name;
  }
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
      CUSTOM: JSON.stringify(name || (entry ? basename(entry) : "")),
      DSLYX_TRACE: JSON.stringify(trace?.config ?? null),
      DSLYX_KIT: JSON.stringify(Boolean(kit)),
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
      ...(kit
        ? {
            "local-example": resolve(here, "kit.jsx"),
            "kit-client": resolve(project, "src/client/index.tsx"),
          }
        : project
          ? {
              "local-example": resolve(here, "project.jsx"),
              "project-settings": resolve(project, "dslyx/settings.mjs"),
              "project-definition": resolve(project, "dslyx/definition.mjs"),
            }
          : { "local-example": entry ? resolve(entry) : resolve(here, "empty.mjs") }),
    },
    plugins: [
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
    try {
      await build.rebuild();
    } catch (error) {
      if (!issue) throw error;
    }
    await build.watch();
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    return { url: "http://" + address() + "/", close, screen: kit ? "main" : "settings.section" };
  } catch (error) {
    await close();
    throw error;
  }
}
