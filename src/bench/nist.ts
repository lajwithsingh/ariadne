/** Evaluate and tune the trial re-ranking methods on a fixed judged pool. */
import { createHash } from "node:crypto";
import { extraRuleConcepts, type Dataset } from "./data.js";
import { createDeterministicCompiler } from "../core/compiler/deterministic.js";
import { BM25 } from "../core/bm25.js";
import type { CompiledRule, Verdict } from "../core/contracts.js";
import { mean, pairedRandomization, scoreRanking, type TopicScores } from "../core/metrics.js";
import { readPatientGraph, SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { registryDemographics, withRegistryDemographics } from "../core/demographics.js";
import { rank, type RankingEvidence, type Weights } from "../core/rank.js";
import { trialSearchText } from "../core/trials.js";
import { applySchema, loadConcepts, loadPatient, loadTrials, trialMetadata } from "../store/load.js";
import { openNodeConnection } from "../store/node.js";
import { prepareRegistryTrials, studyRelevance, type EvidenceOptions } from "../store/queries.js";

const variants = [
  { id: "exact", name: "Exact concept only", evidence: { exactConcept: true } },
  { id: "full", name: "Full hierarchy (compiler v1)", evidence: {} },
  { id: "noDrugClasses", name: "Without drug classes", evidence: { noDrugClasses: true } },
  { id: "noWindows", name: "Without time windows", evidence: { ignoreWindows: true } },
  { id: "unknownAsTrue", name: "Unknown as true", evidence: { unknownAsTrue: true } },
] as const satisfies readonly { id: string; name: string; evidence: EvidenceOptions }[];
const studyWeights = [0, 0.125, 0.25, 0.5, 1, 2];
const studyTieMargin = 0.0001;
const errorSeed = "ariadne-nist-errors-v2";
type Variant = (typeof variants)[number]["id"];
type Method = Variant | "keyword" | "demographics" | "condition";
type CompactVerdict = NonNullable<RankingEvidence["verdicts"]> extends ReadonlyMap<string, infer V> ? V : never;
type Driver = { unlinked?: string; unidentified?: string; exclusion?: string };
type TopicRun = {
  topic: string;
  pool: string[];
  keyword: Map<string, number>;
  study: Map<string, number>;
  demographics: Map<string, CompactVerdict>;
  variants: Record<Variant, Map<string, CompactVerdict>>;
  drivers: Map<string, Driver>;
};
type Scored = { id: Method; name: string; mean: TopicScores; perTopic: ({ topic: string } & TopicScores)[] };

function compact({ state, rules, demographics = [] }: Verdict): CompactVerdict {
  return { state, unknowns: [...rules, ...demographics].filter(({ value }) => value === "unknown").length };
}

function driver({ rules }: Verdict, exclusions: ReadonlySet<string>): Driver {
  const result: Driver = {};
  for (const { proof, rule, value } of rules) {
    if (value === "true" && exclusions.has(rule)) result.exclusion ??= rule;
    if (value !== "unknown") continue;
    if (!proof.atom.concept && proof.atom.kind !== "age" && proof.atom.kind !== "sex") result.unidentified ??= rule;
    else if (!proof.fact && proof.atom.concept) result.unlinked ??= rule;
  }
  return result;
}

/** Index the available judged trials using the NIST keyword baseline. */
export function buildNistKeywordIndex(ds: Dataset): BM25 {
  const judged = new Set([...ds.qrels.values()].flatMap((pool) => [...pool.keys()]));
  const bm25 = new BM25();
  for (const trial of ds.trials.values()) if (judged.has(trial.id)) bm25.add(trial.id, trialSearchText(trial));
  bm25.finish();
  return bm25;
}

/** Prepare safe ranking inputs, with an optional precompiled catalog and shared keyword index. */
export function prepareNist(
  ds: Dataset,
  {
    bm25 = buildNistKeywordIndex(ds),
    compiled,
  }: {
    bm25?: BM25;
    compiled?: ReadonlyMap<string, CompiledRule[]>;
  } = {},
): TopicRun[] {
  const judged = new Set([...ds.qrels.values()].flatMap((pool) => [...pool.keys()]));
  const trials = [...ds.trials.values()].filter(({ id }) => judged.has(id));
  const concepts = new Set(ds.mesh.concepts.map(({ ui }) => ui));
  const compile = createDeterministicCompiler(ds.mesh);
  const catalog = new Map(
    trials.map((trial) => {
      const rules = compiled ? compiled.get(trial.id) : compile(trial);
      if (!rules) throw new Error(`Missing compiled rules for ${trial.id}`);
      return [trial.id, rules] as const;
    }),
  );
  const exclusions = new Set(
    [...catalog.values()].flatMap((rules) => rules.filter(({ kind }) => kind === "exc").map(({ id }) => id)),
  );
  const metadata = new Map(
    trials.map((trial) => [trial.id, trialMetadata(trial, ds.mesh.dict, ds.nameToUi, concepts)]),
  );
  console.log(`Prepared keyword index and registry rules for ${trials.length} trials.`);

  const conn = openNodeConnection();
  try {
    applySchema(conn, { fulltext: false });
    conn.begin();
    try {
      loadConcepts(conn, ds.mesh);
      loadConcepts(conn, {
        concepts: extraRuleConcepts(ds.descriptors, concepts, [...catalog.values()].flat()),
        broader: [],
        drugClasses: [],
      });
      loadTrials(conn, [...metadata.values()]);
      conn.commit();
    } catch (error) {
      conn.rollback();
      throw error;
    }
    const runs: TopicRun[] = [];
    for (const { id: topic, text } of ds.topics) {
      const qrel = ds.qrels.get(topic);
      if (!qrel) throw new Error(`Missing qrels for topic ${topic}`);
      const pool = [...qrel.keys()].filter((id) => metadata.has(id));
      const patientId = `${ds.split}-${topic}`;
      const read = prepareRegistryTrials(conn, pool, catalog);
      conn.begin();
      try {
        const patient = readPatientGraph(patientId, text, SNAPSHOT_REFERENCE_DATE, ds.mesh);
        const checks = new Map(
          pool.map((id) => {
            const trial = metadata.get(id);
            if (!trial) throw new Error("Registry metadata is missing for a judged trial");
            return [id, registryDemographics(patient, trial)] as const;
          }),
        );
        loadPatient(conn, patient);
        const evaluate = read(patientId);
        const verdicts: [Variant, Map<string, CompactVerdict>][] = [];
        const drivers = new Map<string, Driver>();
        for (const { id, evidence } of variants) {
          const result = evaluate(evidence).map((verdict) =>
            withRegistryDemographics(verdict, checks.get(verdict.trial) ?? []),
          );
          verdicts.push([id, new Map(result.map((v) => [v.trial, compact(v)]))]);
          if (id === "full") {
            for (const v of result) if (qrel.get(v.trial) === 2) drivers.set(v.trial, driver(v, exclusions));
          }
        }
        const demographics = new Map(
          [...checks].map(([trial, requirements]) => [
            trial,
            compact(withRegistryDemographics({ trial, state: "eligible", rules: [] }, requirements)),
          ]),
        );
        const byVariant = Object.fromEntries(verdicts) as TopicRun["variants"];
        runs.push({
          topic,
          pool,
          keyword: bm25.score(text, pool),
          study: studyRelevance(conn, patientId, pool),
          demographics,
          variants: byVariant,
          drivers,
        });
      } finally {
        conn.rollback();
      }
      if (runs.length % 15 === 0) console.log(`Evaluated ${runs.length} topic pools.`);
    }
    return runs;
  } finally {
    conn.close();
  }
}

function order(run: TopicRun, method: Method, weights: Weights): string[] {
  if (method === "keyword") return rank(run.pool, run.keyword).map(({ trial }) => trial);
  const studyWeight = method === "demographics" ? 0 : weights.study;
  const verdicts = method === "demographics" || method === "condition" ? run.demographics : run.variants[method];
  return rank(run.pool, run.keyword, {
    study: run.study,
    studyWeight,
    verdicts,
  }).map(({ trial }) => trial);
}

function score(ds: Dataset, runs: readonly TopicRun[], id: Method, name: string, weights: Weights): Scored {
  const perTopic = runs.map((run) => {
    const qrels = ds.qrels.get(run.topic);
    if (!qrels) throw new Error(`Missing judgments for topic ${run.topic}`);
    return { topic: run.topic, ...scoreRanking(order(run, id, weights), qrels) };
  });
  return { id, name, mean: mean(perTopic), perTopic };
}

function paired(proposed: Scored, baseline: Scored, field: "ndcg10" | "excluded10") {
  if (
    proposed.perTopic.length !== baseline.perTopic.length ||
    proposed.perTopic.some((row, i) => row.topic !== baseline.perTopic[i].topic)
  )
    throw new Error("The paired scores must cover the same ordered topics");
  const values = proposed.perTopic.map((row) => row[field]);
  const against = baseline.perTopic.map((row) => row[field]);
  const counts = { wins: 0, losses: 0, ties: 0 };
  for (const [index, value] of values.entries()) {
    const change = field === "ndcg10" ? value - against[index] : against[index] - value;
    if (change > 0) counts.wins++;
    else if (change < 0) counts.losses++;
    else counts.ties++;
  }
  return { p: pairedRandomization(values, against), ...counts };
}

/** Compare compiler outputs on the same selected candidates, keyword statistics and study weight. */
export function scoreCompilerCohort(
  ds: Dataset,
  bm25: BM25,
  compiled: ReadonlyMap<string, CompiledRule[]>,
  weights: Weights,
) {
  const v1 = score(ds, prepareNist(ds, { bm25 }), "full", "Deterministic compiler", weights);
  const v2 = score(ds, prepareNist(ds, { bm25, compiled }), "full", "Model compiler with fallback", weights);
  return { v1, v2, comparisons: { ndcg10: paired(v2, v1, "ndcg10"), excluded10: paired(v2, v1, "excluded10") } };
}

/** Select the smallest predefined study weight within the NDCG@10 tie margin of the 2021 best. */
export function tuneNist(ds: Dataset, runs: readonly TopicRun[]) {
  if (ds.split !== "2021") throw new Error("Tuning is only allowed on 2021");
  const grid = studyWeights.map((study) => ({
    study,
    ndcg10: score(ds, runs, "full", "Full", { study }).mean.ndcg10,
  }));
  return { weights: { study: selectStudyWeight(grid) }, grid };
}

/** Choose the first ascending grid weight within the declared NDCG@10 margin. */
export function selectStudyWeight(grid: readonly { ndcg10: number; study: number }[]): number {
  const best = Math.max(...grid.map(({ ndcg10 }) => ndcg10));
  const selected = grid.find(({ ndcg10 }) => best - ndcg10 <= studyTieMargin);
  if (!selected) throw new Error("No finite NDCG@10 score in the study weight grid");
  return selected.study;
}

/** Score each authorized method and compare Gate B against both declared baselines. */
export function scoreNist(ds: Dataset, runs: readonly TopicRun[], weights: Weights) {
  const methods = [
    score(ds, runs, "keyword", "Keyword only (BM25)", weights),
    score(ds, runs, "demographics", "+ Age and sex", weights),
    score(ds, runs, "condition", "+ Study condition", weights),
    ...variants.map(({ id, name }) => score(ds, runs, id, name, weights)),
  ];
  const get = (id: Method) => {
    const method = methods.find((m) => m.id === id);
    if (!method) throw new Error(`Missing benchmark method ${id}`);
    return method;
  };
  const keyword = get("keyword");
  const exact = get("exact");
  const full = get("full");
  const lowerExcludedThanKeyword = full.mean.excluded10 < keyword.mean.excluded10;
  const higherNdcgThanExact = full.mean.ndcg10 > exact.mean.ndcg10;
  return {
    methods,
    comparisons: {
      ndcgVsKeyword: paired(full, keyword, "ndcg10"),
      excludedVsKeyword: paired(full, keyword, "excluded10"),
      ndcgVsExact: paired(full, exact, "ndcg10"),
      excludedVsExact: paired(full, exact, "excluded10"),
    },
    gateB:
      ds.split === "2021"
        ? {
            lowerExcludedThanKeyword,
            higherNdcgThanExact,
            passed: lowerExcludedThanKeyword && higherNdcgThanExact,
          }
        : undefined,
    compilerV2: { status: "waiting for API key" },
  };
}

function reason(run: TopicRun, trial: string): { cause: string; rule?: string } {
  const demographics = run.demographics.get(trial);
  if (demographics?.state === "ruled_out") return { cause: "Registry age or sex mismatch" };
  const full = run.variants.full.get(trial);
  const result = run.drivers.get(trial);
  if (full?.state === "ruled_out") {
    const rule = result?.exclusion;
    if (run.variants.noDrugClasses.get(trial)?.state !== "ruled_out")
      return { cause: "Exclusion depends on a drug-class path", rule };
    if (run.variants.exact.get(trial)?.state !== "ruled_out")
      return { cause: "Exclusion depends on MeSH hierarchy", rule };
    if (run.variants.noWindows.get(trial)?.state !== "ruled_out")
      return { cause: "Exclusion depends on time-window evaluation", rule };
    return { cause: "A compiled exclusion evaluated true", rule };
  }
  if (demographics?.state === "needs_checking") return { cause: "Registry age or sex unconfirmed" };
  if (result?.unidentified) return { cause: "Unknown rule has no resolved concept", rule: result.unidentified };
  if (result?.unlinked) return { cause: "Unknown rule has no linked patient fact", rule: result.unlinked };
  return {
    cause:
      full?.state === "eligible"
        ? "Lower topical rank among eligible trials"
        : "Lower topical rank or an unmet inclusion",
  };
}

type ErrorRow = {
  topic: string;
  trial: string;
  keywordRank?: number;
  fullRank?: number;
  state: string;
  cause: string;
  rule?: string;
};

function errorTable(rows: readonly ErrorRow[]): string {
  return [
    "| Topic | Trial | Keyword rank | Full rank | Rule state | Observed contributing cause | Rule |",
    "| --- | --- | ---: | ---: | --- | --- | --- |",
    ...rows.map(
      (r) =>
        `| ${r.topic} | ${r.trial} | ${r.keywordRank ?? "—"} | ${r.fullRank ?? "—"} | ${r.state} | ${r.cause} | ${r.rule ?? "—"} |`,
    ),
  ].join("\n");
}

function countCauses(rows: readonly ErrorRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { cause } of rows) counts.set(cause, (counts.get(cause) ?? 0) + 1);
  return counts;
}

function sampleErrors(rows: readonly ErrorRow[]): ErrorRow[] {
  return rows
    .map((row) => ({
      row,
      key: createHash("sha256")
        .update(JSON.stringify([errorSeed, row.topic, row.trial]))
        .digest("hex"),
    }))
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, 20)
    .map(({ row }) => row);
}

/** Generate 2021 error cases with ranking and decision causes and no patient note excerpts. */
export function nistErrors(ds: Dataset, runs: readonly TopicRun[], weights: Weights): string {
  if (ds.split !== "2021") throw new Error("Error analysis is only allowed on 2021");
  const demotions: ErrorRow[] = [];
  const misses: ErrorRow[] = [];
  for (const run of runs) {
    const judgments = ds.qrels.get(run.topic);
    if (!judgments) throw new Error(`Missing judgments for topic ${run.topic}`);
    const keyword = new Map(order(run, "keyword", weights).map((id, i) => [id, i + 1]));
    const full = new Map(order(run, "full", weights).map((id, i) => [id, i + 1]));
    for (const [trial, judgment] of judgments) {
      const fullRank = full.get(trial);
      if (judgment !== 2 || (fullRank !== undefined && fullRank <= 10)) continue;
      const row: ErrorRow = {
        topic: run.topic,
        trial,
        keywordRank: keyword.get(trial),
        fullRank,
        state: run.variants.full.get(trial)?.state ?? "unavailable",
        ...(fullRank === undefined ? { cause: "Registry trial unavailable" } : reason(run, trial)),
      };
      if (row.keywordRank !== undefined && row.keywordRank <= 10) demotions.push(row);
      else misses.push(row);
    }
  }
  const demotionCounts = countCauses(demotions);
  const missCounts = countCauses(misses);
  const causes = [...new Set([...demotionCounts.keys(), ...missCounts.keys()])].sort();
  const summary = [
    "| Observed contributing cause | Wrong demotions | Misses |",
    "| --- | ---: | ---: |",
    ...causes.map((cause) => `| ${cause} | ${demotionCounts.get(cause) ?? 0} | ${missCounts.get(cause) ?? 0} |`),
    `| **Total** | **${demotions.length}** | **${misses.length}** |`,
  ].join("\n");
  return (
    [
      "# 2021 ranking error analysis",
      "NIST labelled each example eligible. Demotions fell out of the keyword top ten. Misses were outside both top tens.",
      "Each error is assigned one observed cause from the decision and ablation outcomes. These counts describe system behavior, with no independent adjudication of the underlying cause.",
      "Ariadne explains trial rules. It is not medical advice.",
      "## All errors by cause",
      summary,
      `Each sample takes up to 20 cases in ascending SHA-256 order of the JSON tuple (seed, topic ID, trial ID), with seed \`${errorSeed}\`.`,
      "## Sampled wrong demotions",
      errorTable(sampleErrors(demotions)),
      "## Sampled misses",
      errorTable(sampleErrors(misses)),
    ].join("\n\n") + "\n"
  );
}
