/** Evaluate an existing local fixture or registry demo against the 2021 development cohort. */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadTopics } from "../bench/data.js";
import { openNodeConnection } from "../store/node.js";
import { createDemoEngine, type DemoSeed } from "../web/engine.js";

const { values } = parseArgs({
  options: {
    trial: { type: "string" },
    rule: { type: "string" },
    narrower: { type: "string" },
    fixtures: { type: "boolean" },
    synthetic: { type: "boolean" },
    report: { type: "boolean" },
  },
});
if (!values.trial || Boolean(values.rule) !== Boolean(values.narrower))
  throw new Error("Pass --trial and optionally both --rule and --narrower");
const seed = JSON.parse(
  readFileSync(values.fixtures ? "web/data/demo.json" : "web/data/registry-2021.json", "utf8"),
) as DemoSeed;
const synthetic = values.fixtures || values.synthetic;
if (values.report && !synthetic) throw new Error("Use --synthetic or --fixtures when writing a demo report");
const cohort = synthetic
  ? (seed.teamCases ?? seed.cases)
  : loadTopics("2021").map(({ id, text }) => ({ id, text, pool: [], keyword: {} }));
const conn = openNodeConnection();
try {
  const engine = createDemoEngine(seed, conn, conn);
  const report =
    JSON.stringify(
      {
        cohort: synthetic ? "synthetic" : "NIST 2021 development",
        trial: values.trial,
        cases: cohort.length,
        ...engine.team(values.trial, values.rule, values.narrower, cohort),
        disclaimer: "Ariadne explains trial rules. It is not medical advice.",
      },
      null,
      2,
    ) + "\n";
  if (values.report)
    writeFileSync(values.fixtures ? "results/trial-team-fixture.json" : "results/trial-team-demo-2021.json", report);
  process.stdout.write(report);
} finally {
  conn.close();
}
