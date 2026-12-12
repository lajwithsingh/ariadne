/** Audit MeSH phrase matches in eligibility criteria from the 2021 judgment pools. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  loadDescriptors,
  loadQrels,
  loadSupplementaryDescriptors,
  loadTrials,
  streamSnapshotEligibility,
} from "../bench/data.js";
import { buildMeshGraph, CLINICAL_COMPOUNDS, DEFAULT_BRANCHES, DICTIONARY_NOISE } from "../core/mesh.js";
import { PhraseDict } from "../core/text.js";

const root = resolve(import.meta.dirname, "../..");
const descriptors = loadDescriptors(undefined, 2025);
const supplementary = loadSupplementaryDescriptors();
const baseline = buildMeshGraph([...descriptors, ...supplementary], DEFAULT_BRANCHES, []);
const names = new Map(baseline.concepts.map(({ ui, name }) => [ui, name]));
// Use published source names when selecting the registry-wide drug vocabulary.
const sourceNames = new PhraseDict();
for (const { name, entries, ui } of [...descriptors, ...supplementary]) {
  for (const term of [name, ...entries]) sourceNames.add(term, ui);
}
const matchedSupplementary = new Set<string>();
let snapshotTrials = 0;
for await (const eligibility of streamSnapshotEligibility()) {
  snapshotTrials++;
  for (const { ids } of sourceNames.match(eligibility)) {
    if (ids.length === 1 && ids[0].startsWith("C")) matchedSupplementary.add(ids[0]);
  }
}
const judged = new Set<string>();
for (const pool of loadQrels("2021").values()) for (const id of pool.keys()) judged.add(id);

const terms = new Map<string, { count: number; ids: Set<string> }>();
let criteria = 0;
const trials = await loadTrials(undefined, judged);
for (const trial of trials.values()) {
  for (const criterion of trial.criteria) {
    criteria++;
    for (const { term, ids } of baseline.dict.match(criterion.text)) {
      const aggregate = terms.get(term) ?? { count: 0, ids: new Set() };
      aggregate.count++;
      for (const id of ids) {
        aggregate.ids.add(id);
      }
      terms.set(term, aggregate);
    }
  }
}

const compoundHeadings = new Set(Object.values(CLINICAL_COMPOUNDS).flat());
const compoundSupplementary = supplementary.filter(({ name }) => compoundHeadings.has(name)).map(({ ui }) => ui);
const auditedIds = new Set([...matchedSupplementary, ...compoundSupplementary]);
const auditedSupplementary = supplementary.filter(({ ui }) => auditedIds.has(ui));
const started = performance.now();
const mesh = buildMeshGraph([...descriptors, ...auditedSupplementary]);
const dictionaryBuildMs = performance.now() - started;
if (dictionaryBuildMs > 10_000) throw new Error(`MeSH dictionary build exceeded 10 seconds (${dictionaryBuildMs} ms)`);

const mostFrequent = [...terms]
  .sort(([a, x], [b, y]) => y.count - x.count || (a < b ? -1 : Number(a > b)))
  .slice(0, 200)
  .map(([term, { count, ids }]) => ({
    term,
    count,
    concepts: [...ids].sort().map((ui) => ({ ui, name: names.get(ui) })),
    retained: mesh.dict.match(term).some(({ term: match }) => match === term),
  }));

mkdirSync(join(root, "results"), { recursive: true });
const output = join(root, "results/mesh-2021.json");
writeFileSync(
  output,
  JSON.stringify(
    {
      split: 2021,
      trials: trials.size,
      criteria,
      concepts: mesh.concepts.length,
      drugClassEdges: mesh.drugClasses.length,
      supplementary: auditedSupplementary.length,
      compoundSupplementary,
      snapshotTrials,
      dictionaryBuildMs,
      excludedAliases: DICTIONARY_NOISE,
      mostFrequent,
    },
    null,
    2,
  ) + "\n",
);
const ids = [...auditedIds].sort();
writeFileSync(join(root, "src/core/mesh-supplementary-2021.json"), JSON.stringify({ ids }, null, 2) + "\n");
console.log(
  `Wrote ${output} (${trials.size} trials, ${criteria} criteria, ${auditedSupplementary.length} supplementary drug records)`,
);
