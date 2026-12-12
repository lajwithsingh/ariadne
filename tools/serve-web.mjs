/** Serve the local demo with no external requests or note handling. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { extname, relative, resolve, sep } from "node:path";

const root = resolve("web");
const mime = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json"],
  [".wasm", "application/wasm"],
  [".ttf", "font/ttf"],
  [".gz", "application/gzip"],
]);
const aura = process.argv.includes("--aura");
const fixture = process.argv.includes("--fixture");
const registry = !fixture;
const port = Number(process.env.ARIADNE_DEMO_PORT ?? (aura ? "4175" : fixture ? "4173" : "4174"));
const registryAssets = new Map([
  ["/data/demo.json", aura ? "/data/registry-aura.json" : "/data/registry-2021.json"],
  ["/sw.js", aura ? "/data/registry-aura-sw.js" : "/data/registry-sw.js"],
]);
// Hosted copies (Fly.io) listen on every interface; the local demo stays on 127.0.0.1.
const host = process.env.ARIADNE_DEMO_HOST ?? "127.0.0.1";
const compressible = new Set([".html", ".js", ".css", ".json", ".wasm", ".ttf"]);
const gzipped = new Map();
const server = createServer(async ({ url, method, headers }, response) => {
  try {
    const path = decodeURIComponent(new URL(url ?? "/", "http://localhost").pathname);
    const target = (registry && registryAssets.get(path)) || (path === "/" ? "/index.html" : path);
    const file = resolve(root, "." + target);
    const asset = relative(root, file).split(sep).join("/").toLowerCase();
    const restricted = asset.startsWith("data/") && path !== "/data/demo.json" && !(registry && path === "/sw.js");
    if (!file.startsWith(root + sep) || restricted || !["HEAD", "GET"].includes(method)) {
      response.writeHead(404).end();
      return;
    }
    let body = await readFile(file);
    const gzip = compressible.has(extname(file)) && /\bgzip\b/.test(String(headers["accept-encoding"] ?? ""));
    if (gzip) {
      if (!gzipped.has(file)) gzipped.set(file, gzipSync(body));
      body = gzipped.get(file);
    }
    response
      .writeHead(200, {
        ...(gzip ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
        "Content-Type": mime.get(extname(file)) ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "frame-ancestors 'none'",
        "Cache-Control": "no-cache",
      })
      .end(method === "GET" ? body : undefined);
  } catch {
    response.writeHead(404).end();
  }
});
server.listen(port, host, () => console.log(`Ariadne is at http://${host}:${port}`));
