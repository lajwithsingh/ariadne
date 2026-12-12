/** Run the NIST re-ranking benchmark. The 2022 split requires the existing freeze. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { dataDir, loadDataset, loadFixtureDataset, parseSplit } from "../bench/data.js";
import { FROZEN, WEIGHTS, freezeHash } from "../bench/freeze.js";
import { nistErrors, prepareNist, scoreNist, tuneNist } from "../bench/nist.js";

const root = resolve(import.meta.dirname, "../..");
const weightsSchema = z.object({ study: z.number().nonnegative() });

async function main() {
  const { values } = parseArgs({
    options: {
      split: { type: "string" },
      tune: { type: "boolean" },
      freeze: { type: "boolean" },
      fixtures: { type: "boolean" },
    },
  });
  if (values.freeze) {
    if (values.split || values.tune || values.fixtures) throw new Error("--freeze is a standalone command");
    if (!existsSync(WEIGHTS)) throw new Error("Tune on 2021 before freezing the benchmark");
    writeFileSync(FROZEN, `${freezeHash()}  weights + src + schema\n`, { flag: "wx" });
    console.log("Recorded the benchmark freeze.");
    return;
  }
  const split = parseSplit(values.split);
  if (values.fixtures && (split !== "2021" || values.tune))
    throw new Error("Fixture benchmarks use the saved 2021 settings");
  if (values.tune && split !== "2021") throw new Error("Tuning is only allowed on 2021");
  if (split === "2022" && existsSync(join(root, "results", "2022.json"))) {
    throw new Error("The frozen 2022 benchmark has already been scored");
  }
  if (!values.tune && !existsSync(WEIGHTS)) throw new Error("Tune on 2021 before scoring a saved configuration");
  const ds = values.fixtures
    ? loadFixtureDataset(join(root, "tests/fixtures"))
    : await loadDataset(split, dataDir(), undefined, { judgedOnly: true });
  const runs = prepareNist(ds);
  const tuning = values.tune ? tuneNist(ds, runs) : undefined;
  const weights = tuning?.weights ?? weightsSchema.parse(JSON.parse(readFileSync(WEIGHTS, "utf8")));
  if (tuning) {
    mkdirSync(join(root, "config"), { recursive: true });
    writeFileSync(WEIGHTS, JSON.stringify(weights, null, 2) + "\n");
  }
  const report = {
    split,
    topics: runs.length,
    trials: ds.trials.size,
    weights,
    tuning: tuning?.grid,
    ...scoreNist(ds, runs, weights),
  };
  if (values.fixtures) {
    mkdirSync(join(root, "results"), { recursive: true });
    writeFileSync(
      join(root, "results/fixture-2021.json"),
      JSON.stringify({ ...report, fixture: true }, null, 2) + "\n",
    );
    console.log("Wrote results/fixture-2021.json");
    return;
  }
  const { ndcgVsKeyword, excludedVsKeyword, ndcgVsExact, excludedVsExact } = report.comparisons;
  const comparisons = [
    ["Keyword only (BM25)", "NDCG@10", ndcgVsKeyword],
    ["Keyword only (BM25)", "Excluded@10", excludedVsKeyword],
    ["Exact concept only", "NDCG@10", ndcgVsExact],
    ["Exact concept only", "Excluded@10", excludedVsExact],
  ] as const;
  const table =
    [
      `# NIST ${split} judged-pool re-ranking`,
      "",
      `Each method ranks only trials judged for that topic. BM25 IDF is computed over the ${report.trials.toLocaleString("en-US")} registry trials in the judged pool for this split.`,
      "",
      "| Method | NDCG@10 | P@10 | MRR | Excluded@10 |",
      "| --- | ---: | ---: | ---: | ---: |",
      ...report.methods.map(
        ({ name, mean }) =>
          `| ${name} | ${mean.ndcg10.toFixed(6)} | ${mean.p10.toFixed(6)} | ${mean.rr.toFixed(6)} | ${mean.excluded10.toFixed(6)} |`,
      ),
      "| Compiler v2 | Separate paired development comparison | | | |",
      "",
      "The Unknown as true variant demotes trials with unresolved exclusion evidence. Unread numeric limits remain unknown. Its lower Excluded@10 can be accompanied by lower NDCG@10 when eligible trials move down.",
      "",
      "## Full hierarchy paired comparisons",
      "",
      "A win means higher NDCG@10 or lower Excluded@10 on that topic. P-values use the two-sided paired randomization test.",
      "",
      "| Baseline | Metric | p-value | Wins | Losses | Ties |",
      "| --- | --- | ---: | ---: | ---: | ---: |",
      ...comparisons.map(
        ([baseline, metric, { p, wins, losses, ties }]) =>
          `| ${baseline} | ${metric} | ${p.toFixed(6)} | ${wins} | ${losses} | ${ties} |`,
      ),
      "",
      ...(report.gateB ? [`Gate B **${report.gateB.passed ? "passed" : "failed"}**.`] : []),
    ].join("\n") + "\n";
  mkdirSync(join(root, "results"), { recursive: true });
  writeFileSync(join(root, "results", `${split}.json`), JSON.stringify(report, null, 2) + "\n", {
    flag: split === "2022" ? "wx" : "w",
  });
  writeFileSync(join(root, "results", `${split}.md`), table, { flag: split === "2022" ? "wx" : "w" });
  if (split === "2021") writeFileSync(join(root, "results", "errors-2021.md"), nistErrors(ds, runs, weights));
  console.log(table);
  if (report.gateB && !report.gateB.passed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Benchmark failed");
  process.exitCode = 1;
});
