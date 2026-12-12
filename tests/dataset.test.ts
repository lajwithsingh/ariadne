import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadDataset, loadDescriptors, loadMeshDescriptors, loadTrials } from "../src/bench/data.js";
import { verifyManifest, writeManifest } from "../src/bench/manifest.js";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    existsSync: (path: string) => !path.endsWith("FROZEN.sha256") && fs.existsSync(path),
  };
});

let dir: string;
const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ariadne-dataset-"));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("the 2021 dataset loads without any 2022 inputs", async () => {
  const id = "NCT00000001";
  writeFileSync(join(dir, "d2025.bin"), fixture("mesh-mini.bin"));
  writeFileSync(join(dir, "topics2021.xml"), fixture("topics.xml"));
  writeFileSync(join(dir, "qrels2021.txt"), `1 0 ${id} 2\n`);
  writeFileSync(
    join(dir, "trials-judged.jsonl.gz"),
    gzipSync(JSON.stringify({ id, xml: fixture(`${id}.xml`).toString("utf8") }) + "\n"),
  );
  const dataset = await loadDataset("2021", dir, loadDescriptors(dir));
  expect(dataset.topics).toHaveLength(1);
  expect(dataset.trials.has(id)).toBe(true);
  expect(dataset.qrels.get("1")?.get(id)).toBe(2);
});

test("production loading rejects a missing supplementary release", () => {
  writeFileSync(join(dir, "d2025.bin"), fixture("mesh-mini.bin"));
  expect(() => loadMeshDescriptors(dir)).toThrow("Missing required MeSH file c2025.bin");
});

test("the holdout refuses access before the freeze, even before loading the dataset", async () => {
  await expect(loadDataset("2022", dir)).rejects.toThrow("the 2022 topics can only be read after --freeze");
});

test("a corrupt gzip catalog fails instead of returning a partial trial set", async () => {
  writeFileSync(join(dir, "trials-judged.jsonl.gz"), "invalid gzip");
  await expect(loadTrials(dir)).rejects.toThrow("Cannot load trials-judged.jsonl.gz");
});

test("the manifest rejects a same-length one-byte edit and cannot be overwritten", async () => {
  const name = "example.bin";
  const path = join(dir, name);
  const sources = new Map([[name, "https://example.com/example.bin"]]);
  writeFileSync(path, Buffer.from([1, 2, 3]));
  await writeManifest(dir, sources);
  await expect(verifyManifest(dir, sources)).resolves.toBe(1);
  writeFileSync(path, Buffer.from([1, 2, 4]));
  await expect(writeManifest(dir, sources)).rejects.toMatchObject({ code: "EEXIST" });
  await expect(verifyManifest(dir, sources)).rejects.toThrow(`${name} does not match MANIFEST.json`);
});
