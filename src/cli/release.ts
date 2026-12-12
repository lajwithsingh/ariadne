/** Build a local Relate release database and integrity inventory from the committed registry slice. */
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import metadata from "../../package.json" with { type: "json" };
import { fileFingerprint } from "../bench/manifest.js";
import { schemaVersion } from "../core/contracts.js";
import { writeRegistryDatabase } from "../store/node.js";
import type { RegistryRows } from "../store/registry.js";

const npm = process.env.npm_execpath;
if (!npm) throw new Error("Run this command through npm run release");

const seedPath = "web/data/registry-2021.json";
const seed = JSON.parse(await readFile(seedPath, "utf8")) as RegistryRows;
const sbom = execFileSync(process.execPath, [npm, "sbom", "--sbom-format", "cyclonedx", "--package-lock-only"], {
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
});
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
await mkdir("build", { recursive: true });
const output = await mkdtemp(join("build", "release-"));
const graph = "ariadne-registry-2021.rl";
const bom = "sbom.cdx.json";
const manifest = "manifest.json";
writeRegistryDatabase(join(output, graph), seed);
await writeFile(join(output, bom), sbom);

const artifacts = await Promise.all(
  [graph, bom].map(async (file) => ({ file, ...(await fileFingerprint(join(output, file))) })),
);
await writeFile(
  join(output, manifest),
  JSON.stringify({ schemaVersion, version: metadata.version, revision, source: seedPath, artifacts }, null, 2) + "\n",
);
const manifestFingerprint = await fileFingerprint(join(output, manifest));
await writeFile(
  join(output, "SHA256SUMS"),
  [...artifacts, { file: manifest, ...manifestFingerprint }].map(({ file, sha256 }) => `${sha256}  ${file}\n`).join(""),
);
console.log(`Wrote the local Ariadne release bundle to ${output}`);
