import { readFileSync } from "node:fs";

const nist = "src/bench/nist.ts";
function region(file, first, afterLast) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8").split("\n");
  const start = source.findIndex((line) => line.startsWith(first));
  const end = source.findIndex((line) => line.startsWith(afterLast));
  if (start < 0 || end <= start) throw new Error(`Cannot locate mutation region in ${file}`);
  return `${file}:${start + 1}-${end}`;
}

export default {
  mutate: [
    "src/core/evaluator/*.ts",
    "src/core/units.ts",
    "src/core/temporal.ts",
    "src/core/rank.ts",
    "src/core/metrics.ts",
    "src/core/compiler/*.ts",
    "src/core/demographics.ts",
    region(nist, "function order(", "function reason("),
  ],
  testRunner: "vitest",
  coverageAnalysis: "perTest",
  concurrency: 4,
  reporters: ["clear-text", "progress", "json"],
  jsonReporter: { fileName: "build/mutation-full.json" },
  thresholds: { high: 90, low: 80, break: 80 },
  ignorePatterns: [
    "/data",
    "web/data/*",
    "!web/data/demo.json",
    "build",
    "results/*",
    "!results/fixture-2021.json",
  ],
};
