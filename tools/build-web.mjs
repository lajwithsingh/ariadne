/** Build browser bundles and an integrity-checked offline asset inventory. */
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

await build({
  entryPoints: { app: "src/web/main.ts", "ariadne.worker": "src/web/worker.ts" },
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
  outdir: "web",
});
await mkdir("web/licenses", { recursive: true });
const copies = [
  ["node_modules/@relate/relate-wasm/relate_bg.wasm", "relate_bg.wasm"],
  ["node_modules/zod/LICENSE", "licenses/Zod.txt"],
];
await Promise.all(copies.map(([input, dest]) => copyFile(input, "web/" + dest)));
const assets = [
  "app.js",
  "ariadne.worker.js",
  "style.css",
  "data/demo.json",
  "fonts/Inter.ttf",
  "fonts/JetBrainsMono.ttf",
  "licenses/NOTICE.txt",
  "licenses/Apache-2.0.txt",
  ...copies.map(([, output]) => output),
];
const hash = async (file) =>
  "sha256-" +
  createHash("sha256")
    .update(await readFile("web/" + file))
    .digest("base64");
const integrities = Object.fromEntries(await Promise.all(assets.map(async (name) => [name, await hash(name)])));
const html = (await readFile("web/index.html", "utf8"))
  .replace(/\r\n/g, "\n")
  .replace(/href="style\.css"(?: integrity="[^"]+")?/, `href="style.css" integrity="${integrities["style.css"]}"`)
  .replace(/src="app\.js"(?: integrity="[^"]+")?/, `src="app.js" integrity="${integrities["app.js"]}"`);
await writeFile("web/index.html", html);
integrities["index.html"] = await hash("index.html");
const serviceWorker = (await readFile("src/web/service-worker.js", "utf8")).replace(/\r\n/g, "\n");
const writeWorker = (path, assets) => {
  const manifest = JSON.stringify(assets);
  const version = createHash("sha256").update(manifest).digest("hex").slice(0, 16);
  return writeFile(path, `const CACHE = "ariadne-${version}";\nconst ASSETS = ${manifest};\n${serviceWorker}`);
};
await writeWorker("web/sw.js", integrities);
await writeWorker("web/data/registry-sw.js", {
  ...integrities,
  "data/demo.json": await hash("data/registry-2021.json"),
});
if (process.argv.includes("--aura")) {
  await writeWorker("web/data/registry-aura-sw.js", {
    ...integrities,
    "data/demo.json": await hash("data/registry-aura.json"),
  });
}
