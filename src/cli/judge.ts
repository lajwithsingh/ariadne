/** One offline command for a judge: check the Relate store, answer the sample patients and confirm the answers repeat. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { conditionTrialsCypher, openNodeConnection, registryConditionTrials } from "../store/node.js";
import { openVerifiedStore } from "../store/verify.js";
import { createDemoEngine, type DemoSeed } from "../web/engine.js";

const storePath = "store/ariadne-registry-2021.rl";
const seedPath = "web/data/registry-2021.json";
const recordPath = "results/judge-2021.json";
const condition = "Breast Neoplasms";
const write = process.argv.includes("--write");
const seed = JSON.parse(readFileSync(seedPath, "utf8")) as DemoSeed;

const answers = () => {
  const conn = openNodeConnection();
  try {
    const engine = createDemoEngine(seed, conn, conn);
    return seed.cases.map(({ id, label, text, pool, keyword }) => {
      const { ranking, verdicts } = engine.match(text, SNAPSHOT_REFERENCE_DATE, pool, keyword);
      const states = new Map(verdicts.map(({ trial, state }) => [trial, state]));
      const order = ranking.map(({ trial }) => [trial, states.get(trial)]);
      const count = (state: string) => order.filter(([, s]) => s === state).length;
      return {
        id,
        label: label ?? id,
        eligible: count("eligible"),
        needs_checking: count("needs_checking"),
        ruled_out: count("ruled_out"),
        answerSha256: createHash("sha256").update(JSON.stringify(order)).digest("hex"),
      };
    });
  } finally {
    conn.close();
  }
};

const step = (n: number, title: string) => console.log(`\n${n}. ${title}`);
const fail = (message: string): never => {
  console.error(`FAIL: ${message}`);
  process.exit(1);
};

step(1, `Open the Relate store ${storePath} read-only and compare it with ${seedPath}`);
const store = openVerifiedStore(storePath, seed);
let trialsStudying: number;
try {
  console.log(`   PASS: ${JSON.stringify(store.counts)}, no patient data`);
  step(2, "Ask the store a Cypher question");
  console.log(`   ${conditionTrialsCypher}\n   $condition = "${condition}"`);
  trialsStudying = registryConditionTrials(store.conn, condition).size;
  console.log(`   PASS: ${trialsStudying} trials study ${condition} or a narrower heading`);
} finally {
  store.close();
}

step(3, "Answer the synthetic sample patients against all trials, in a rolled-back transaction");
const first = answers();
for (const { label, eligible, needs_checking, ruled_out } of first)
  console.log(`   ${label}: ${eligible} eligible, ${needs_checking} needs checking, ${ruled_out} ruled out`);

step(4, "Ask again in a fresh graph: the answers must repeat");
if (JSON.stringify(answers()) !== JSON.stringify(first)) fail("A second run gave different answers");
console.log("   PASS: identical rankings and verdicts");

const record = {
  version: 1,
  snapshotDate: SNAPSHOT_REFERENCE_DATE,
  store: store.counts,
  condition,
  trialsStudying,
  cases: first,
};
if (write) {
  writeFileSync(recordPath, JSON.stringify(record, null, 2) + "\n");
  console.log(`\nWrote ${recordPath}`);
} else {
  step(5, `Compare with the answers recorded in ${recordPath}`);
  if (JSON.stringify(record) !== JSON.stringify(JSON.parse(readFileSync(recordPath, "utf8"))))
    fail("The answers differ from the recorded ones");
  console.log("   PASS: same rankings and verdicts as the recorded run");
}
console.log("\nAll checks passed.");
