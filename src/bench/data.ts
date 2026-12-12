/**
 * Loads the files written by tools/fetch-data.mjs from the data folder
 * (ARIADNE_DATA, default ./data).
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createGunzip, gunzipSync } from "node:zlib";
import { z } from "zod";
import type { CompiledRule } from "../core/contracts.js";
import { expressionAtoms } from "../core/compiler/deterministic.js";
import sources from "../../tools/data-sources.json" with { type: "json" };
import supplementary2021 from "../core/mesh-supplementary-2021.json" with { type: "json" };
import { buildMeshGraph, parseAsciiMesh, type Descriptor, type MeshGraph } from "../core/mesh.js";
import { parseQrels, type Qrels } from "../core/metrics.js";
import { parseTopics } from "../core/patient.js";
import { parseTrialXml, type Trial } from "../core/trials.js";
import { assertFrozen } from "./freeze.js";

/** Resolve the configured local data directory. */
export const dataDir = () => resolve(process.env.ARIADNE_DATA ?? "data");

/** The development or held-out TREC split. */
export type Split = "2021" | "2022";

/** Validate a TREC split argument, defaulting to development. */
export function parseSplit(value = "2021"): Split {
  if (value === "2021" || value === "2022") return value;
  throw new Error("--split must be 2021 or 2022");
}

/** The TREC trial catalog, MeSH graph and selected split. */
export interface Dataset {
  descriptors: Descriptor[];
  mesh: MeshGraph;
  nameToUi: Map<string, string>;
  trials: Map<string, Trial>;
  split: Split;
  topics: ReturnType<typeof parseTopics>;
  qrels: Qrels;
}

/** Load the authored fixture corpus from tracked source files. */
export function loadFixtureDataset(dir: string): Dataset {
  const descriptors = parseAsciiMesh(readFileSync(join(dir, "mesh-mini.bin"), "latin1"));
  const trials = new Map<string, Trial>();
  for (const name of readdirSync(dir)
    .filter((file) => /^NCT\d{8}\.xml$/.test(file))
    .sort()) {
    const trial = parseTrialXml(readFileSync(join(dir, name), "utf8"));
    if (!trial) throw new Error(`Invalid fixture trial ${name}`);
    trials.set(trial.id, trial);
  }
  return {
    split: "2021",
    descriptors,
    trials,
    mesh: buildMeshGraph(descriptors),
    nameToUi: new Map(descriptors.map(({ name, ui }) => [name, ui])),
    topics: parseTopics(readFileSync(join(dir, "topics.xml"), "utf8")),
    qrels: parseQrels(readFileSync(join(dir, "qrels.txt"), "utf8")),
  };
}

/** Read the newest valid ASCII MeSH descriptor file (d<year>.bin[.gz]) in the data folder. */
export function loadDescriptors(dir = dataDir(), year?: number): Descriptor[] {
  const files = readdirSync(dir)
    .filter((n) => /^d\d{4}\.bin(\.gz)?$/.test(n) && (year === undefined || n.startsWith(`d${year}.`)))
    .sort()
    .reverse();
  for (const f of files) {
    const raw = readFileSync(join(dir, f));
    const text = (f.endsWith(".gz") ? gunzipSync(raw) : raw).toString("latin1");
    if (text.trimStart().startsWith("*NEWRECORD")) return parseAsciiMesh(text);
    console.warn(`skipping ${f}: not an ASCII MeSH file`);
  }
  throw new Error(
    `no valid MeSH file (d${year ?? "<year>"}.bin.gz) in ${dir}; run node tools/fetch-data.mjs data --mesh-only`,
  );
}

/** Load the matching 2025 supplementary MeSH source after checking its pinned SHA-256. */
export function loadSupplementaryDescriptors(dir = dataDir(), ids?: ReadonlySet<string>): Descriptor[] {
  const { name, sha256 } = sources.meshSupplementary;
  const path = join(dir, name);
  if (!existsSync(path))
    throw new Error(`Missing required MeSH file ${name}; run node tools/fetch-data.mjs data --mesh-only`);
  const raw = readFileSync(path);
  if (createHash("sha256").update(raw).digest("hex") !== sha256) throw new Error(`SHA-256 mismatch for ${name}`);
  return parseAsciiMesh(raw.toString("latin1"), ids);
}

/** Load matching MeSH 2025 descriptors and the required audited supplementary records. */
export function loadMeshDescriptors(dir = dataDir()): Descriptor[] {
  const descriptors = loadDescriptors(dir, 2025);
  const supplementary = loadSupplementaryDescriptors(dir, new Set(supplementary2021.ids));
  return [...descriptors, ...supplementary];
}

/** Resolve registry rule concepts outside the indexed MeSH dictionary projection. */
export function extraRuleConcepts(
  descriptors: readonly Descriptor[],
  indexed: ReadonlySet<string>,
  rules: readonly CompiledRule[],
): MeshGraph["concepts"] {
  const needed = new Set<string>();
  for (const { root } of rules) {
    for (const { atom } of expressionAtoms(root)) {
      if (atom.concept && !indexed.has(atom.concept)) needed.add(atom.concept);
    }
  }
  return descriptors.filter(({ ui }) => needed.has(ui)).map(({ ui, name, trees }) => ({ ui, name, trees }));
}

const judgedTrial = z.object({ id: z.string().regex(/^NCT\d{8}$/), xml: z.string().min(1) });

async function* readLines(file: string): AsyncGenerator<string> {
  const stream = createReadStream(file).compose(createGunzip()).setEncoding("utf8");
  let pending = "";
  for await (const chunk of stream as AsyncIterable<string>) {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop() ?? "";
    yield* lines;
  }
  if (pending) yield pending;
}

const compactEligibility = z.object({ eligibility: z.string() });
const compactRegistryTrial = compactEligibility.extend({
  id: z.string().regex(/^NCT\d{8}$/),
  title: z.string(),
  conditions: z.array(z.string()),
  conditionMesh: z.array(z.string()),
  interventionMesh: z.array(z.string()),
  sex: z.string(),
  minAge: z.string(),
  maxAge: z.string(),
  status: z.string(),
  phase: z.string(),
});

async function* streamCompactRegistry(dir: string): AsyncGenerator<unknown> {
  for await (const line of readLines(join(dir, "trials-all-compact.jsonl.gz"))) {
    if (line.trim()) yield JSON.parse(line) as unknown;
  }
}

/** Stream public criterion text from the compact registry snapshot without consulting judgments. */
export async function* streamSnapshotEligibility(dir = dataDir()): AsyncGenerator<string> {
  for await (const row of streamCompactRegistry(dir)) yield compactEligibility.parse(row).eligibility;
}

/** Stream validated public trial records from the compact registry snapshot. */
export async function* streamSnapshotTrials(dir = dataDir()): AsyncGenerator<z.infer<typeof compactRegistryTrial>> {
  for await (const row of streamCompactRegistry(dir)) yield compactRegistryTrial.parse(row);
}

/** Stream the judged trial catalog, optionally retaining only the supplied trial IDs. */
export async function loadTrials(dir = dataDir(), only?: ReadonlySet<string>): Promise<Map<string, Trial>> {
  const out = new Map<string, Trial>();
  let lineNumber = 0;
  try {
    for await (const line of readLines(join(dir, "trials-judged.jsonl.gz"))) {
      lineNumber++;
      if (!line.trim()) continue;
      const { id, xml } = judgedTrial.parse(JSON.parse(line));
      if (only && !only.has(id)) continue;
      const trial = parseTrialXml(xml);
      if (trial?.id !== id) throw new Error("XML trial ID does not match the catalog entry");
      out.set(id, trial);
    }
  } catch (error) {
    throw new Error(`Cannot load trials-judged.jsonl.gz after reading ${lineNumber} lines`, { cause: error });
  }
  return out;
}

/** Read judgment metadata without opening any topic descriptions. */
export function loadQrels(split: Split, dir = dataDir(), sha256?: string): Qrels {
  return parseQrels(readBenchmarkText(dir, `qrels${split}.txt`, sha256));
}

/** Read one set of topic descriptions, enforcing the freeze for the holdout. */
export function loadTopics(split: Split, dir = dataDir(), sha256?: string): ReturnType<typeof parseTopics> {
  if (split === "2022") assertFrozen();
  return parseTopics(readBenchmarkText(dir, `topics${split}.xml`, sha256));
}

function readBenchmarkText(dir: string, name: string, sha256?: string): string {
  const bytes = readFileSync(join(dir, name));
  if (sha256 && createHash("sha256").update(bytes).digest("hex") !== sha256)
    throw new Error(name + " does not match the registered benchmark fingerprint");
  return bytes.toString("utf8");
}

/** Load one split, checking the freeze before accessing held-out topics. */
export async function loadDataset(
  split: Split,
  dir = dataDir(),
  fixtureDescriptors?: Descriptor[],
  options: { judgedOnly?: boolean } = {},
): Promise<Dataset> {
  const topics = loadTopics(split, dir);
  const descriptors = fixtureDescriptors ?? loadMeshDescriptors(dir);
  const mesh = buildMeshGraph(descriptors);
  const qrels = loadQrels(split, dir);
  const trialIds = options.judgedOnly ? new Set([...qrels.values()].flatMap((pool) => [...pool.keys()])) : undefined;
  return {
    descriptors,
    mesh,
    nameToUi: new Map(descriptors.map((d) => [d.name, d.ui])),
    trials: await loadTrials(dir, trialIds),
    split,
    topics,
    qrels,
  };
}
