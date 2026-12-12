/** Measure compiled eligibility evidence on registry-sized input with a synthetic patient. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { extraRuleConcepts, loadMeshDescriptors, loadQrels, loadTrials } from "../bench/data.js";
import { createDeterministicCompiler } from "../core/compiler/deterministic.js";
import type { PatientGraph } from "../core/contracts.js";
import { buildMeshGraph } from "../core/mesh.js";
import {
  applySchema,
  loadCompiledRules,
  loadConcepts,
  loadPatient,
  loadTrials as loadRegistry,
  trialMetadata,
} from "../store/load.js";
import { openNodeConnection } from "../store/node.js";
import { prepareStoredTrials } from "../store/queries.js";
import type { QueryConnection } from "../store/connection.js";

const root = resolve(import.meta.dirname, "../..");
const poolIds = [...loadQrels("2021").values()].map((pool) => [...pool.keys()].sort());
poolIds.sort((a, b) => b.length - a.length);
const largest = poolIds[0];
if (!largest?.length) throw new Error("No 2021 registry pool IDs are available");
const loaded = await loadTrials(undefined, new Set(largest));
const pool = largest.filter((id) => loaded.has(id));
console.log(`Loaded ${pool.length} registry records for the evidence check.`);
const descriptors = loadMeshDescriptors();
const names = new Map(descriptors.map(({ name, ui }) => [name, ui]));
const mesh = buildMeshGraph(descriptors);
const known = new Set(mesh.concepts.map(({ ui }) => ui));
const compile = createDeterministicCompiler(mesh);
const rules = [...loaded.values()].flatMap(compile);
const supplemental = extraRuleConcepts(descriptors, known, rules);

const synthetic: PatientGraph = {
  id: "wp5-timing-fixture",
  age: 62,
  sex: "female",
  refDate: "2021-04-27",
  facts: [
    { concept: "D009203", certainty: "past", span: "Synthetic dated event", when: { at: "2019-04-27" } },
    { concept: "D003920", certainty: "present", span: "Synthetic chronic condition" },
    { concept: "D004317", certainty: "present", span: "Synthetic medication" },
    {
      concept: "D006442",
      certainty: "present",
      span: "Synthetic laboratory measurement",
      value: { v: 7.2, unit: "%" },
    },
  ],
};
const durationsMs: number[] = [];
const preparationStarted = performance.now();
let preparationMs = 0;
let poolPreparationMs = 0;
const queryDurationsMs: number[] = [];
const conn = openNodeConnection();
try {
  applySchema(conn, { fulltext: false });
  conn.begin();
  loadConcepts(conn, mesh);
  loadConcepts(conn, { concepts: supplemental, broader: [], drugClasses: [] });
  loadRegistry(
    conn,
    [...loaded.values()].map((trial) => trialMetadata(trial, mesh.dict, names, known)),
  );
  loadCompiledRules(conn, rules);
  conn.commit();
  preparationMs = performance.now() - preparationStarted;
  console.log(`Stored ${rules.length} compiled rules. Measuring evidence and evaluation.`);
  let profileNext = false;
  const profiled: QueryConnection = {
    query: (cypher, params) => {
      const began = performance.now();
      const result = conn.query(cypher, params);
      if (profileNext) queryDurationsMs.push(performance.now() - began);
      return result;
    },
  };
  const planStart = performance.now();
  const evaluate = prepareStoredTrials(profiled, pool);
  poolPreparationMs = performance.now() - planStart;
  conn.begin();
  try {
    loadPatient(conn, synthetic);
    for (let iteration = 0; iteration < 5; iteration++) {
      const start = performance.now();
      profileNext = iteration === 0;
      const verdicts = evaluate(synthetic.id);
      durationsMs.push(performance.now() - start);
      if (verdicts.length !== pool.length || !verdicts.some(({ rules }) => rules.length > 0)) {
        throw new Error("Evidence evaluation did not return the loaded pool");
      }
    }
  } finally {
    conn.rollback();
  }
} finally {
  conn.close();
}
const maxMs = Math.max(...durationsMs);
const budgetMs = 1000;
const report = {
  split: 2021,
  patient: "hand-built fixture",
  poolTrials: pool.length,
  missingTrials: largest.length - pool.length,
  compiledRules: rules.length,
  runtime: process.version,
  preparationMs,
  poolPreparationMs,
  firstRunQueryDurationsMs: queryDurationsMs,
  durationsMs,
  maxMs,
  budgetMs,
  passed: maxMs <= budgetMs,
};
mkdirSync(join(root, "results"), { recursive: true });
const destination = join(root, "results", "evaluator-evidence-2021.json");
writeFileSync(destination, JSON.stringify(report, null, 2) + "\n");
console.log(`Measured the synthetic patient across ${report.poolTrials} registry trials. Wrote ${destination}.`);
if (!report.passed) process.exitCode = 1;
