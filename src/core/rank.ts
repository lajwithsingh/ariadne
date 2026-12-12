/** Rank a judged pool by eligibility, topical relevance, then uncertainty. */
import type { PatientGraph, Verdict } from "./contracts.js";
import { registryDemographics } from "./demographics.js";

/** The topical condition weight selected on the development split. */
export interface Weights {
  study: number;
}

/** Ranking inputs shared by the browser and the benchmark. */
export interface RankingEvidence {
  verdicts?: ReadonlyMap<string, { state: Verdict["state"]; unknowns: number }>;
  study?: ReadonlyMap<string, number>;
  demographicMismatches?: ReadonlySet<string>;
  studyWeight?: number;
}

/** One trial's rank inputs and its rule verdict when available. */
export interface Ranked {
  trial: string;
  score: number;
  keyword: number;
  state?: Verdict["state"];
  unknowns: number;
}

const priorities = { eligible: 2, needs_checking: 1, ruled_out: 0 } as const;

/** Check an explicit age or sex conflict against registry metadata. */
export function demographicMismatch(
  patient: Pick<PatientGraph, "age" | "sex">,
  trial: { minAge: number | null; maxAge: number | null; sex: string },
): boolean {
  return registryDemographics(patient, trial).some(({ value }) => value === "false");
}

/** Convert an up/down hierarchy distance into a condition-match relevance signal. */
export function studyScore(steps: number): number {
  if (steps === 0) return 1;
  if (steps > 0) return Math.max(0, 1 - 0.2 * steps);
  return Math.max(0, 0.6 + 0.15 * steps);
}

/** Order by eligibility state, normalized BM25 plus study match, then fewest unknown rules. */
export function rank(
  pool: readonly string[],
  keyword: ReadonlyMap<string, number>,
  { verdicts, study, demographicMismatches, studyWeight = 0 }: RankingEvidence = {},
): Ranked[] {
  const maxKeyword = Math.max(1e-9, ...pool.map((trial) => keyword.get(trial) ?? 0));
  const ordered: Ranked[] = pool.map((trial) => {
    const bm25 = (keyword.get(trial) ?? 0) / maxKeyword;
    const verdict = verdicts?.get(trial);
    const state = demographicMismatches?.has(trial) ? "ruled_out" : verdict?.state;
    const unknowns = verdict?.unknowns ?? 0;
    return { trial, score: bm25 + studyWeight * (study?.get(trial) ?? 0), keyword: bm25, state, unknowns };
  });
  return ordered.sort(
    (a, b) =>
      priorities[b.state ?? "needs_checking"] - priorities[a.state ?? "needs_checking"] ||
      b.score - a.score ||
      a.unknowns - b.unknowns ||
      a.trial.localeCompare(b.trial),
  );
}
