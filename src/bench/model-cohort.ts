/** Fix the candidate pool for the paired compiler comparison before any model runs. */
import { createHash } from "node:crypto";
import registration from "../../config/model-cohort-2021.json" with { type: "json" };
import { rank } from "../core/rank.js";
import type { Dataset } from "./data.js";
import { buildNistKeywordIndex } from "./nist.js";

/** Derive the preregistered topic IDs and display them in numeric order. */
export function selectModelTopics(ids: Iterable<string>, seed: string): string[] {
  return [...new Set(ids)]
    .map((id) => ({
      id,
      hash: createHash("sha256")
        .update(seed + id, "utf8")
        .digest("hex"),
    }))
    .sort((a, b) => a.hash.localeCompare(b.hash))
    .slice(0, 30)
    .map(({ id }) => id)
    .sort((a, b) => Number(a) - Number(b));
}

/** Apply the fixed BM25 depth to 2021 using the same corpus statistics as the main benchmark. */
export function restrictModelCohort(dataset: Dataset) {
  if (dataset.split !== "2021") throw new Error("The compiler comparison is restricted to 2021");
  const topics = selectModelTopics(dataset.qrels.keys(), registration.seed);
  if (topics.join(",") !== registration.topics.join(","))
    throw new Error("The registered 2021 topics do not match the judgments");
  const topicSet = new Set(topics);
  const bm25 = buildNistKeywordIndex(dataset);
  const selected = dataset.topics.filter(({ id }) => topicSet.has(id));
  if (selected.length !== topics.length) throw new Error("The registered topic set is incomplete");
  const qrels: Dataset["qrels"] = new Map();
  for (const { id, text } of selected) {
    const judged = dataset.qrels.get(id);
    if (!judged) throw new Error("A registered topic lacks judgments");
    const available = [...judged.keys()].filter((trial) => dataset.trials.has(trial));
    const candidates = rank(available, bm25.score(text, available)).slice(0, registration.depth);
    if (candidates.length !== registration.depth) throw new Error(`Topic ${id} lacks its required candidate depth`);
    qrels.set(id, new Map(candidates.map(({ trial }) => [trial, judged.get(trial) ?? 0])));
  }
  const candidateIds = new Set([...qrels.values()].flatMap((pool) => [...pool.keys()]));
  const trials = new Map([...dataset.trials].filter(([id]) => candidateIds.has(id)));
  return { dataset: { ...dataset, topics: selected, qrels, trials }, bm25, registration };
}
