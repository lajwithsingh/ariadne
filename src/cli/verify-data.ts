/** Record fingerprints or verify the complete local TREC, MeSH and Chia dataset. */
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import sources from "../../tools/data-sources.json" with { type: "json" };
import { dataDir, loadDescriptors, loadQrels, loadTopics, loadTrials } from "../bench/data.js";
import { verifyManifest, writeManifest } from "../bench/manifest.js";

function inventory(dir: string): Map<string, string> {
  const files = new Map(Object.entries(sources.trec));
  for (const url of sources.snapshot.parts) {
    const name = basename(new URL(url).pathname);
    if (existsSync(join(dir, name))) files.set(name, url);
  }
  for (const name of ["trials-judged.jsonl.gz", "trials-all-compact.jsonl.gz", "missing-trials.txt"]) {
    files.set(name, sources.snapshot.page);
  }
  for (const url of sources.mesh) {
    const name = basename(new URL(url).pathname);
    for (const file of [name, `${name}.gz`]) {
      if (!files.has(file) && existsSync(join(dir, file))) files.set(file, url);
    }
  }
  if (![...files.keys()].some((name) => /^d\d{4}\.bin(\.gz)?$/.test(name))) {
    throw new Error("No supported MeSH descriptor was found in the data directory");
  }
  for (const [name, { url }] of Object.entries(sources.chia)) files.set(name, url);
  return files;
}

async function checkDataset(dir: string): Promise<void> {
  const topics = loadTopics("2021", dir);
  const development = loadQrels("2021", dir);
  const holdout = loadQrels("2022", dir);
  if (topics.length !== 75 || development.size !== 75 || new Set(topics.map((topic) => topic.id)).size !== 75) {
    throw new Error("Expected 75 distinct 2021 topics and corresponding judgment pools");
  }
  if (topics.some((topic) => !development.has(topic.id))) throw new Error("The 2021 topic and qrel IDs differ");
  if (holdout.size !== 50) throw new Error("Expected 50 distinct 2022 topic IDs in the qrels");

  const judged = new Set<string>();
  for (const pools of [development, holdout]) {
    for (const pool of pools.values()) for (const id of pool.keys()) judged.add(id);
  }
  const found = (await loadTrials(dir, judged)).size;
  const coverage = found / judged.size;
  console.log(`2021 topics: ${topics.length}; 2022 topic IDs from qrels: ${holdout.size}`);
  console.log(`Judged trials found: ${found} of ${judged.size} (${(coverage * 100).toFixed(2)}%)`);
  if (coverage < 0.98) throw new Error("Judged trial coverage is below 98%");
  console.log(`MeSH descriptors: ${loadDescriptors(dir).length}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--write-manifest")) {
    throw new Error("Usage: npm run data:verify -- [--write-manifest]");
  }
  const dir = dataDir();
  const files = inventory(dir);
  if (args[0] === "--write-manifest") {
    await writeManifest(dir, files);
    console.log(`Wrote MANIFEST.json for ${files.size} data artifacts`);
    return;
  }
  console.log(`Verified ${await verifyManifest(dir, files)} data artifacts against MANIFEST.json`);
  await checkDataset(dir);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Data verification failed");
  process.exitCode = 1;
});
