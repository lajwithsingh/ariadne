import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import fixture from "../results/fixture-2021.json" with { type: "json" };
import { loadFixtureDataset } from "../src/bench/data.js";
import { WEIGHTS } from "../src/bench/freeze.js";
import { buildNistKeywordIndex, prepareNist, scoreCompilerCohort, scoreNist } from "../src/bench/nist.js";
import { createDeterministicCompiler } from "../src/core/compiler/deterministic.js";
import type { Weights } from "../src/core/rank.js";

test("the synthetic benchmark reproduces its checked-in report", () => {
  const data = loadFixtureDataset(join(import.meta.dirname, "fixtures"));
  const runs = prepareNist(data);
  const weights = JSON.parse(readFileSync(WEIGHTS, "utf8")) as Weights;
  expect({
    ...scoreNist(data, runs, weights),
    split: "2021",
    trials: data.trials.size,
    topics: runs.length,
    weights,
    fixture: true,
  }).toEqual(fixture);
});

test("paired compiler scoring gives the same results for equivalent rule catalogs", () => {
  const data = loadFixtureDataset(join(import.meta.dirname, "fixtures"));
  const compile = createDeterministicCompiler(data.mesh);
  const catalog = new Map([...data.trials.values()].map((trial) => [trial.id, compile(trial)]));
  const report = scoreCompilerCohort(data, buildNistKeywordIndex(data), catalog, fixture.weights);
  expect(report.v2.perTopic).toEqual(report.v1.perTopic);
  expect(report.comparisons).toEqual({
    ndcg10: { p: 1, wins: 0, losses: 0, ties: data.topics.length },
    excluded10: { p: 1, wins: 0, losses: 0, ties: data.topics.length },
  });
});
