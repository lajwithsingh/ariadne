import { expect, test } from "vitest";
import { BM25, terms } from "../../src/core/bm25.js";
import { matchScores, mean, pairedRandomization, parseQrels, scoreRanking } from "../../src/core/metrics.js";

test("NDCG gives linear gain to excluded trials while precision and RR count only eligible ones", () => {
  const judged = parseQrels("q 0 eligible 2\r\nq 0 excluded 1\nq 0 irrelevant 0\ninvalid").get("q");
  if (!judged) throw new Error("The fixture judgments did not parse");
  const scores = scoreRanking(["excluded", "unjudged", "eligible", "irrelevant"], judged);
  const ideal = 2 + 1 / Math.log2(3);
  // Excluded contributes one at rank 1. Eligible contributes 2 / log2(4) at rank 3.
  expect(scores.ndcg10).toBeCloseTo(2 / ideal, 12);
  expect(scores.p10).toBe(1 / 10);
  expect(scores.rr).toBe(1 / 3);
  expect(scores.excluded10).toBe(1);
  expect(scoreRanking(["excluded", "eligible"], judged, 1)).toEqual({
    ndcg10: 1 / 2,
    p10: 0,
    rr: 1 / 2,
    excluded10: 1,
  });
});

test("handles empty judgments, all-irrelevant rankings and micro-averaging denominators", () => {
  const zeros = { ndcg10: 0, p10: 0, rr: 0, excluded10: 0 };
  expect(mean([])).toEqual(zeros);
  expect(scoreRanking(["known", "unknown"], new Map([["known", 0]]))).toEqual(zeros);
  expect(mean([zeros, { ndcg10: 1, p10: 0.2, rr: 0.5, excluded10: 2 }])).toEqual({
    ndcg10: 0.5,
    p10: 0.1,
    rr: 0.25,
    excluded10: 1,
  });
  expect(matchScores(0, 0, 0)).toEqual({ precision: 0, recall: 0, f1: 0 });
  expect(matchScores(2, 3, 4)).toEqual({ precision: 2 / 3, recall: 1 / 2, f1: 4 / 7 });
});

test("paired randomization is symmetric, yields one for equal observations and detects a consistent difference", () => {
  const zero = Array<number>(12).fill(0);
  const one = Array<number>(12).fill(1);
  expect(pairedRandomization(zero, zero, 100, 42)).toBe(1);
  const p = pairedRandomization(one, zero);
  expect(p).toBe(pairedRandomization(zero, one));
  expect(p).toBeGreaterThan(0);
  expect(p).toBeLessThan(0.01);
});

test("BM25 score matches the hand calculation for repeated queries, IDF and document lengths", () => {
  const index = new BM25(1, 1);
  index.add("short", "Fever fever");
  index.add("long", "fever chills cough nausea");
  index.finish();
  const result = index.score("fever fever chills", new Set(["short", "long", "unknown"]));
  // Average length 3. Fever spans both documents (IDF log(6/5)); chills spans one (IDF log(2)).
  // Short document normalization gives 4/(2+2/3) = 3/2. Long gives 2/(1+4/3) = 6/7.
  expect(result.get("short")).toBeCloseTo(3 * Math.log(6 / 5), 12);
  expect(result.get("long")).toBeCloseTo((6 / 7) * (2 * Math.log(6 / 5) + Math.log(2)), 12);
  expect(result.get("unknown")).toBe(0);
});

test("BM25 ignores stop words and scores empty documents and unknown terms at zero", () => {
  const index = new BM25();
  index.finish();
  expect(index.score("fever", ["absent"]).get("absent")).toBe(0);
  expect(terms("The patient had a cough and fever.")).toEqual(["cough", "fever"]);
  index.add("empty", "the patient");
  index.finish();
  expect(index.score("missing", ["empty"]).get("empty")).toBe(0);
});
