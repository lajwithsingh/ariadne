import { expect, test } from "vitest";
import registration from "../../config/model-cohort-2021.json" with { type: "json" };
import type { Dataset } from "../../src/bench/data.js";
import { selectModelTopics } from "../../src/bench/model-cohort.js";
import { nistErrors, scoreNist, selectStudyWeight, tuneNist } from "../../src/bench/nist.js";
import { buildMeshGraph } from "../../src/core/mesh.js";

type TopicRun = Parameters<typeof scoreNist>[1][number];

test("reproduces the complete preregistered development topic selection in either input order", () => {
  const ids = Array.from({ length: 75 }, (_, index) => String(index + 1));
  expect(selectModelTopics(ids, registration.seed)).toEqual(registration.topics);
  expect(selectModelTopics(ids.reverse(), registration.seed)).toEqual(registration.topics);
});

const dataset = (qrels: Dataset["qrels"], split: Dataset["split"] = "2021"): Dataset => ({
  qrels,
  split,
  descriptors: [],
  mesh: buildMeshGraph([]),
  nameToUi: new Map(),
  trials: new Map(),
  topics: [],
});

function topic(topicId: string, pool: string[], overrides: Partial<TopicRun> = {}): TopicRun {
  return {
    topic: topicId,
    pool,
    keyword: new Map(pool.map((id, index) => [id, pool.length - index])),
    study: new Map(),
    demographics: new Map(),
    variants: {
      full: new Map(),
      exact: new Map(),
      noDrugClasses: new Map(),
      noWindows: new Map(),
      unknownAsTrue: new Map(),
    },
    drivers: new Map(),
    ...overrides,
  };
}

test("tunes only on 2021 and takes the first weight within the NDCG tie margin", () => {
  const run = topic("one", ["first", "target"], {
    keyword: new Map([
      ["first", 1],
      ["target", 0.88],
    ]),
    study: new Map([["target", 0.3]]),
  });
  const qrels = new Map([
    [
      "one",
      new Map([
        ["first", 0],
        ["target", 2],
      ]),
    ],
  ]);
  const result = tuneNist(dataset(qrels), [run]);
  expect(result.weights).toEqual({ study: 0.5 });
  expect(result.grid.map(({ study }) => study)).toEqual([0, 0.125, 0.25, 0.5, 1, 2]);
  expect(result.grid[3].ndcg10).toBe(1);
  expect(result.grid[2].ndcg10).toBeLessThan(1);
  expect(() => tuneNist(dataset(qrels, "2022"), [run])).toThrow("only allowed on 2021");
});

test("pairs both metrics by topic and uses both Gate B conditions", () => {
  const neutral = Array.from({ length: 9 }, (_, index) => `neutral-${index}`);
  const runs = [
    topic("win", ["excluded", ...neutral, "target"]),
    topic("loss", ["target", ...neutral, "excluded"]),
    topic("tie", ["target", ...neutral]),
  ];
  for (const id of ["full", "noDrugClasses", "noWindows", "unknownAsTrue"] as const) {
    runs[0].variants[id].set("target", { state: "eligible", unknowns: 0 });
    runs[0].variants[id].set("excluded", { state: "ruled_out", unknowns: 0 });
  }
  runs[1].variants.full.set("excluded", { state: "eligible", unknowns: 0 });
  runs[1].variants.full.set("target", { state: "ruled_out", unknowns: 0 });
  const qrels = new Map(
    runs.map(({ topic }) => [
      topic,
      new Map([
        ["target", 2],
        ["excluded", 1],
      ]),
    ]),
  );
  const ds = dataset(qrels);
  const report = scoreNist(ds, runs, { study: 0 });
  expect(report.comparisons.ndcgVsKeyword).toEqual({ p: 1, wins: 1, losses: 1, ties: 1 });
  expect(report.comparisons.excludedVsKeyword).toEqual({ p: 1, wins: 1, losses: 1, ties: 1 });
  expect(report.gateB).toEqual({ lowerExcludedThanKeyword: false, higherNdcgThanExact: false, passed: false });
  const win = scoreNist(ds, [runs[0]], { study: 0 });
  expect(win.gateB?.passed).toBe(true);
  expect(win.comparisons.excludedVsKeyword).toMatchObject({ wins: 1, losses: 0, ties: 0 });
  runs[0].variants.exact = new Map(runs[0].variants.full);
  expect(scoreNist(ds, [runs[0]], { study: 0 }).gateB).toEqual({
    lowerExcludedThanKeyword: true,
    higherNdcgThanExact: false,
    passed: false,
  });
  expect(scoreNist(dataset(qrels, "2022"), runs, { study: 0 }).gateB).toBeUndefined();
});

test("counts every eligible miss before sampling, including a missing registry record", () => {
  const candidates = Array.from({ length: 40 }, (_, index) => `trial-${index.toString().padStart(2, "0")}`);
  const run = topic("one", candidates);
  const demoted = candidates[9];
  run.demographics.set(demoted, { state: "ruled_out", unknowns: 0 });
  run.variants.full.set(demoted, { state: "ruled_out", unknowns: 0 });
  const classCase = candidates[12];
  run.variants.full.set(classCase, { state: "ruled_out", unknowns: 0 });
  run.drivers.set(classCase, { exclusion: "class-rule" });
  run.drivers.set(candidates[13], { unidentified: "fixture-rule" });
  const qrels = new Map([["one", new Map([...candidates, "missing"].map((id) => [id, 2]))]]);
  const report = nistErrors(dataset(qrels), [run], { study: 0 });
  expect(report).toContain("| **Total** | **1** | **30** |");
  expect(report).toContain("| Registry age or sex mismatch | 1 | 0 |");
  expect(report).toContain("| Unknown rule has no resolved concept | 0 | 1 |");
  expect(report).toContain("| Exclusion depends on a drug-class path | 0 | 1 |");
  expect(report).toContain("| Registry trial unavailable | 0 | 1 |");
  expect(report.match(/^\| one \|/gm)).toHaveLength(21);
  const reversed = new Map([["one", new Map([...(qrels.get("one") ?? [])].reverse())]]);
  expect(nistErrors(dataset(reversed), [run], { study: 0 })).toBe(report);
  expect(() => nistErrors(dataset(qrels, "2022"), [run], { study: 0 })).toThrow("only allowed on 2021");
});

test("uses an inclusive narrow tie margin when selecting a study weight", () => {
  expect(
    selectStudyWeight([
      { study: 0, ndcg10: 0 },
      { study: 2, ndcg10: 0.0001 },
    ]),
  ).toBe(0);
  expect(
    selectStudyWeight([
      { study: 0, ndcg10: 0 },
      { study: 2, ndcg10: 0.001 },
    ]),
  ).toBe(2);
  expect(() => selectStudyWeight([])).toThrow("No finite");
});
