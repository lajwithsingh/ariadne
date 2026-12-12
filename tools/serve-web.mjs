/** Serve the local demo with no external requests or note handling. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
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
const server = createServer(async ({ url, method }, response) => {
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
    const body = await readFile(file);
    response
      .writeHead(200, {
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
server.listen(port, "127.0.0.1", () => console.log(`Ariadne is at http://127.0.0.1:${port}`));
