/** Derive ambiguous one-word patient-reader matches from public registry eligibility. */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadDescriptors, streamSnapshotEligibility } from "../bench/data.js";
import { inBranches } from "../core/mesh.js";
import { stem, tokens } from "../core/text.js";

const policies = { entryAliasPerTrial: 0.002, generalBehaviorPerTrial: 0.00002 };
const surfaceKinds = new Map<string, { clinicalHeading: boolean; generalBehavior: boolean }>();
const preferred = new Map<string, { id: string; heading: string }[]>();
// Preserve official disease, procedure, substance-use and behavioral-symptom vocabulary.
const clinicalBranches = ["C", "F03", "E02", "E04", "F01.145.126", "F01.145.317", "F01.145.805", "F01.145.958"];
for (const descriptor of loadDescriptors(undefined, 2025)) {
  const clinical = inBranches(descriptor.trees, clinicalBranches);
  const generalBehavior = inBranches(descriptor.trees, ["F01"]) && !clinical;
  for (const [index, surface] of [descriptor.name, ...descriptor.entries].entries()) {
    const parts = tokens(surface);
    if (parts.length !== 1 || !/^[a-z]{4,}$/.test(parts[0].text)) continue;
    const word = stem(parts[0].text);
    if (index === 0) {
      const headings = preferred.get(word) ?? [];
      headings.push({ id: descriptor.ui, heading: descriptor.name });
      preferred.set(word, headings);
    }
    const kinds = surfaceKinds.get(word) ?? { clinicalHeading: false, generalBehavior: false };
    kinds.clinicalHeading ||= clinical || (index === 0 && !generalBehavior);
    kinds.generalBehavior ||= generalBehavior;
    surfaceKinds.set(word, kinds);
  }
}

const frequencies = new Map<string, number>();
let trials = 0;
for await (const eligibility of streamSnapshotEligibility()) {
  trials++;
  const distinct = new Set<string>();
  for (const { text } of tokens(eligibility)) {
    const word = stem(text);
    if (surfaceKinds.get(word)?.clinicalHeading === false) distinct.add(word);
  }
  for (const word of distinct) frequencies.set(word, (frequencies.get(word) ?? 0) + 1);
}
if (trials !== 375_580) throw new Error(`Expected the complete April 2021 snapshot, received ${trials} trials`);

function select(aliasScale: number, behaviorScale: number) {
  return [...frequencies]
    .flatMap(([word, documents]) => {
      const minimum = surfaceKinds.get(word)?.generalBehavior
        ? policies.generalBehaviorPerTrial * behaviorScale
        : policies.entryAliasPerTrial * aliasScale;
      return documents / trials >= minimum ? [{ word, documents }] : [];
    })
    .sort((a, b) => (a.word < b.word ? -1 : Number(a.word > b.word)));
}
const legacy = select(1, 1);
const words = legacy.filter(({ word }) => !preferred.has(word));
const baseline = new Set(words.map(({ word }) => word));
const sensitivity = [
  [0.5, 1],
  [2, 1],
  [1, 0.5],
  [1, 2],
].map(([aliasScale, behaviorScale]) => {
  const selected = select(aliasScale, behaviorScale);
  const filtered = new Set(selected.filter(({ word }) => !preferred.has(word)).map(({ word }) => word));
  return {
    aliasScale,
    behaviorScale,
    legacyWords: selected.length,
    words: filtered.size,
    added: [...filtered].filter((word) => !baseline.has(word)),
    removed: [...baseline].filter((word) => !filtered.has(word)),
  };
});
const preferredHeadingRemovals: { id: string; heading: string; reason: string }[] = [];
const restoredPreferredHeadings = legacy.flatMap(({ word, documents }) =>
  (preferred.get(word) ?? []).map((heading) => ({
    ...heading,
    word,
    documents,
    reason: "Preferred MeSH heading. Registry frequency does not establish lexical ambiguity.",
  })),
);
const output = resolve(import.meta.dirname, "../core/reader-stopwords-2021.json");
writeFileSync(
  output,
  JSON.stringify(
    {
      source: "2021-04-27 registry eligibility",
      trials,
      policies,
      preferredHeadingRemovals,
      restoredPreferredHeadings,
      sensitivity,
      words,
    },
    null,
    2,
  ) + "\n",
);
console.log(`Wrote ${words.length} frequency-filtered aliases and the preferred-heading audit to ${output}`);
