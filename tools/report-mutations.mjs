/** Write aggregate Stryker counts without embedding source files in results. */
import { readFileSync, writeFileSync } from "node:fs";

const report = JSON.parse(readFileSync("build/mutation-full.json", "utf8"));
const output = process.argv[2] ?? "results/mutation.json";
const files = {};
for (const [file, data] of Object.entries(report.files)) {
  const counts = {};
  for (const { status } of data.mutants) counts[status] = (counts[status] ?? 0) + 1;
  files[file] = counts;
}
const totals = {};
for (const counts of Object.values(files)) {
  for (const [status, count] of Object.entries(counts)) totals[status] = (totals[status] ?? 0) + count;
}
const detected = (totals.Killed ?? 0) + (totals.Timeout ?? 0);
const valid = detected + (totals.Survived ?? 0) + (totals.NoCoverage ?? 0);
if (!valid) throw new Error("Mutation run returned no valid mutants");
writeFileSync(
  output,
  JSON.stringify(
    {
      totals,
      valid,
      detected,
      score: (100 * detected) / valid,
      files,
    },
    null,
    2,
  ) + "\n",
);
