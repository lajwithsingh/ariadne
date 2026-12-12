/**
 * TREC Clinical Trials measures. Judgments: 0 = not relevant, 1 = excluded
 * (the patient has the condition but an exclusion applies), 2 = eligible.
 *  - NDCG@10 with graded gains (as trec_eval ndcg_cut: gain = judgment).
 *  - P@10 and reciprocal rank count only eligible (2) as relevant.
 *  - Excluded@10: how many excluded (1) trials sit in the top 10. This is
 *    the harm measure Ariadne leads with: a top-10 slot a patient would
 *    spend on a trial they are ruled out of.
 */
export type Qrels = Map<string, Map<string, number>>;

/** Count maximum one-to-one matches in adjacency lists indexed by proposed item. */
export function maximumMatches(edges: readonly (readonly number[])[]): number {
  const assigned = new Map<number, number>();
  function augment(item: number, seen: Set<number>): boolean {
    for (const target of edges[item]) {
      if (seen.has(target)) continue;
      seen.add(target);
      const previous = assigned.get(target);
      if (previous === undefined || augment(previous, seen)) {
        assigned.set(target, item);
        return true;
      }
    }
    return false;
  }
  for (const item of edges.keys()) augment(item, new Set());
  return assigned.size;
}

/** Compute micro precision, recall and F1 from aggregate binary match counts. */
export function matchScores(
  correct: number,
  predicted: number,
  expected: number,
): {
  precision: number;
  recall: number;
  f1: number;
} {
  return {
    precision: predicted ? correct / predicted : 0,
    recall: expected ? correct / expected : 0,
    f1: predicted + expected ? (2 * correct) / (predicted + expected) : 0,
  };
}

export function parseQrels(text: string): Qrels {
  const q: Qrels = new Map();
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 4) continue;
    const [topic, , doc, rel] = p as [string, string, string, string];
    const pool = q.get(topic) ?? new Map<string, number>();
    pool.set(doc, Number(rel));
    q.set(topic, pool);
  }
  return q;
}

export interface TopicScores {
  ndcg10: number;
  p10: number;
  rr: number;
  excluded10: number;
}

export function scoreRanking(ranking: string[], judged: Map<string, number>, k = 10): TopicScores {
  const rel = (id: string) => judged.get(id) ?? 0;
  let dcg = 0;
  for (let i = 0; i < Math.min(k, ranking.length); i++) dcg += rel(ranking[i]) / Math.log2(i + 2);
  const ideal = [...judged.values()].sort((a, b) => b - a);
  let idcg = 0;
  for (let i = 0; i < Math.min(k, ideal.length); i++) idcg += ideal[i] / Math.log2(i + 2);
  const top = ranking.slice(0, k);
  const firstEligible = ranking.findIndex((id) => rel(id) === 2);
  return {
    ndcg10: idcg > 0 ? dcg / idcg : 0,
    p10: top.filter((id) => rel(id) === 2).length / k,
    rr: firstEligible >= 0 ? 1 / (firstEligible + 1) : 0,
    excluded10: top.filter((id) => rel(id) === 1).length,
  };
}

export function mean(rows: TopicScores[]): TopicScores {
  const n = Math.max(1, rows.length);
  const sum = (f: keyof TopicScores) => rows.reduce((s, r) => s + r[f], 0) / n;
  return { ndcg10: sum("ndcg10"), p10: sum("p10"), rr: sum("rr"), excluded10: sum("excluded10") };
}

/** Two-sided paired randomization test on per-topic differences. */
export function pairedRandomization(a: number[], b: number[], trials = 20000, seed = 7): number {
  const d = a.map((x, i) => x - b[i]);
  const obs = Math.abs(d.reduce((s, x) => s + x, 0));
  let s = seed >>> 0;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  let hits = 0;
  for (let t = 0; t < trials; t++) {
    let tot = 0;
    for (const x of d) tot += rnd() < 0.5 ? x : -x;
    if (Math.abs(tot) >= obs - 1e-12) hits++;
  }
  return (hits + 1) / (trials + 1);
}
