/**
 * Export the local demo graph as Relate WASM seed rows.
 * The registry demo uses historical trials with synthetic cases.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import registryDemo from "../../config/demo-registry-2021.json" with { type: "json" };
import { createDeterministicCompiler, expressionAtoms } from "../core/compiler/deterministic.js";
import { BM25 } from "../core/bm25.js";
import {
  extraRuleConcepts,
  loadDataset,
  loadFixtureDataset,
  loadMeshDescriptors,
  loadQrels,
  loadTrials,
  parseSplit,
} from "../bench/data.js";
import { buildMeshGraph, type MeshGraph } from "../core/mesh.js";
import { readPatientGraph, SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { trialMetadata } from "../store/load.js";
import { trialSearchText } from "../core/trials.js";

const root = resolve(import.meta.dirname, "../..");
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const split = parseSplit(arg("split"));
const fixture = process.argv.includes("--fixtures");
const registry = process.argv.includes("--registry");
if ((fixture || registry) && split !== "2021") throw new Error("The demo uses the 2021 snapshot");
if (registry && (fixture || arg("topics"))) throw new Error("Registry mode uses the committed synthetic cases");

async function loadRegistryDemo() {
  const judged2021 = new Set([...loadQrels("2021").values()].flatMap((pool) => [...pool.keys()]));
  for (const id of registryDemo.trialIds)
    if (!judged2021.has(id)) throw new Error(`Demo trial ${id} is outside the 2021 catalog`);
  const descriptors = loadMeshDescriptors();
  const catalog = await loadTrials(undefined, judged2021);
  const sizeable = [...catalog.values()].filter(
    ({ criteria }) => criteria.length >= 2 && criteria.length <= registryDemo.maxCriteria,
  );
  const selectedIds = new Set(registryDemo.trialIds);
  for (const { pattern, limit } of registryDemo.conditions) {
    const matcher = new RegExp(pattern, "i");
    sizeable
      .filter(({ conditions }) => conditions.some((condition) => matcher.test(condition)))
      .map(({ id }) => id)
      .sort()
      .filter((id) => !selectedIds.has(id))
      .slice(0, limit)
      .forEach((id) => selectedIds.add(id));
  }
  const selected = [...selectedIds];
  if (selected.length !== registryDemo.catalogLimit)
    throw new Error(`The local registry demo catalog has ${selected.length} trials, not ${registryDemo.catalogLimit}`);
  const trials = new Map(
    selected.map((id) => {
      const trial = catalog.get(id);
      if (!trial) throw new Error(`Missing registered demo trial ${id}`);
      return [id, trial];
    }),
  );
  return {
    descriptors,
    mesh: buildMeshGraph(descriptors),
    nameToUi: new Map(descriptors.map(({ name, ui }) => [name, ui])),
    trials,
    topics: registryDemo.cases,
    qrels: new Map<string, Map<string, number>>(),
  };
}

const ds = fixture
  ? loadFixtureDataset(join(root, "tests/fixtures"))
  : registry
    ? await loadRegistryDemo()
    : await loadDataset(split);
const topicIds = (
  arg("topics") ??
  ds.topics
    .slice(0, 6)
    .map((t) => t.id)
    .join(",")
).split(",");
const weights = JSON.parse(readFileSync(join(root, "config/weights.json"), "utf8"));

const known = new Set(ds.mesh.concepts.map((c) => c.ui));
const bm25 = new BM25();
for (const t of ds.trials.values()) bm25.add(t.id, trialSearchText(t));
bm25.finish();

const cases = topicIds.map((id) => {
  const topic = ds.topics.find((t) => t.id === id);
  if (!topic) throw new Error(`no topic ${id} in ${split}`);
  const judged = ds.qrels.get(id);
  if (!registry && !judged) throw new Error(`no judgments for topic ${id} in ${split}`);
  const pool = registry ? [...ds.trials.keys()] : [...(judged?.keys() ?? [])].filter((t) => ds.trials.has(t));
  const kw = bm25.score(topic.text, pool);
  const sample = registry ? registryDemo.cases.find((entry) => entry.id === id) : undefined;
  return {
    split,
    id,
    text: topic.text,
    ...(sample && { label: sample.label, focusTrial: sample.focusTrial }),
    pool,
    keyword: Object.fromEntries(pool.map((t) => [t, kw.get(t) ?? 0])),
    ...(judged && { nist: Object.fromEntries(pool.map((t) => [t, judged.get(t)])) }),
  };
});

const trialIds = new Set(cases.flatMap((c) => c.pool));
const compile = createDeterministicCompiler(ds.mesh);
const selected = [...trialIds].map((id) => {
  const trial = ds.trials.get(id);
  if (!trial) throw new Error(`missing trial ${id} from the catalog`);
  return trial;
});
const rules = selected.flatMap(compile);
const concepts = [...ds.mesh.concepts, ...extraRuleConcepts(ds.descriptors, known, rules)];
const trials = selected.map((trial) => trialMetadata(trial, ds.mesh.dict, ds.nameToUi, known, ds.mesh.drugClasses));

function registryVocabulary(mesh: MeshGraph): Set<string> {
  const roots = new Set(
    trials.flatMap(({ studies, interventionClasses }) => [...studies, ...(interventionClasses ?? [])]),
  );
  for (const { root } of rules) for (const { atom } of expressionAtoms(root)) if (atom.concept) roots.add(atom.concept);
  for (const { id, text } of cases) {
    const patient = readPatientGraph(id, text, SNAPSHOT_REFERENCE_DATE, mesh);
    for (const fact of patient.facts) roots.add(fact.concept);
  }
  const retained = new Set(roots);
  // Follow both directions separately to preserve the evaluator's bounded, directed hierarchy paths.
  for (const [source, target] of [
    ["from", "to"],
    ["to", "from"],
  ] as const) {
    let frontier = roots;
    for (let hop = 0; hop < 3; hop++) {
      frontier = new Set(mesh.broader.filter((edge) => frontier.has(edge[source])).map((edge) => edge[target]));
      for (const id of frontier) retained.add(id);
    }
  }
  for (const { from, to } of mesh.drugClasses) {
    if (roots.has(from)) retained.add(to);
    if (retained.has(to)) retained.add(from);
  }
  return retained;
}

const vocabulary = registry ? registryVocabulary(ds.mesh) : undefined;
const available = (id: string) => !vocabulary || vocabulary.has(id);

/** Every combination of the listed history facts, so a trial team sees how each rule moves a cohort. */
function syntheticCohort({ opening, ages, factors }: typeof registryDemo.teamCohort) {
  return Array.from({ length: 2 ** factors.length }, (_, mask) => ({
    label: `Synthetic patient ${mask + 1}`,
    text: [
      `A ${ages[mask % ages.length]}-year-old ${opening}`,
      ...factors.map(({ has, denies }, bit) => (mask & (1 << bit) ? has : denies)),
    ].join(" "),
  }));
}

const seed = {
  ...(registry && { snapshotDate: "2021-04-27", teamTrial: registryDemo.teamTrial }),
  source: fixture
    ? "Synthetic Ariadne fixture trials and notes"
    : registry
      ? "Historical ClinicalTrials.gov snapshot dated April 27, 2021 · Synthetic sample patients · MeSH 2025 (NLM)"
      : "TREC Clinical Trials 2021/2022 (NIST), ClinicalTrials.gov snapshot of 2021-04-27, MeSH (NLM)",
  weights,
  concepts: concepts.filter(({ ui }) => available(ui)).map(({ ui, name, trees }) => [ui, name, trees]),
  broader: ds.mesh.broader.filter(({ from, to }) => available(from) && available(to)).map(({ from, to }) => [from, to]),
  drugClasses: ds.mesh.drugClasses.filter(({ from, to }) => available(from) && available(to)),
  dict: ds.mesh.terms.filter(([, id]) => available(id)),
  trials,
  rules,
  cases,
  ...(fixture && { teamCases: registryDemo.fixtureTeamCases }),
  ...(registry && { teamCases: syntheticCohort(registryDemo.teamCohort) }),
};
mkdirSync(join(root, "web/data"), { recursive: true });
const out = join(
  root,
  fixture ? "web/data/demo.json" : registry ? "web/data/registry-2021.json" : "web/data/seed.json",
);
writeFileSync(out, JSON.stringify(seed));
console.log(
  `wrote ${out}: ${seed.concepts.length} concepts, ${seed.trials.length} trials, ${seed.rules.length} criteria, ${cases.length} cases, ${(JSON.stringify(seed).length / 1048576).toFixed(1)} MB`,
);
