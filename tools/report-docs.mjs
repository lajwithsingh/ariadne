/** Populate the README and Devpost scoreboards from generated result files. */
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const read = async (name) => JSON.parse(await readFile(`results/${name}.json`, "utf8"));
const [nist, reader, readerGate, chia, judge, snapshot] = await Promise.all([
  read("2021"),
  read("reader-dev2-2021"),
  read("reader-2021"),
  read("chia"),
  read("judge-2021"),
  read("lockedout-2021"),
]);
const count = (value) => value.toLocaleString("en-US");
const compilerName = "compiler-v2-2021";
const compiler = existsSync(`results/${compilerName}.json`) ? await read(compilerName) : undefined;
const excludedP = nist.comparisons.excludedVsKeyword.p;
const excludedOutcome = excludedP < 0.05 ? "statistically significant" : "not statistically significant";
const hierarchyP = nist.comparisons.ndcgVsExact.p;
const hierarchyOutcome = hierarchyP < 0.05 ? "statistically significant" : "not statistically significant";
const gateHeadline = !nist.gateB.passed
  ? "Gate B failed."
  : excludedP < 0.05 && hierarchyP < 0.05
    ? "Gate B passed."
    : "Gate B met on point estimates; the paired differences below are not both statistically significant.";
const scores = [
  "## Development results",
  "",
  `**${gateHeadline}** Scores use the 2021 NIST judged pools.`,
  "",
  "| Method | NDCG@10 | Excluded@10 |",
  "| --- | ---: | ---: |",
  ...nist.methods
    .filter(({ id }) => ["keyword", "exact", "full"].includes(id))
    .map(({ name, mean }) => `| ${name} | ${mean.ndcg10.toFixed(3)} | ${mean.excluded10.toFixed(3)} |`),
  "",
  `The paired NDCG@10 difference versus BM25 was ${nist.comparisons.ndcgVsKeyword.p < 0.05 ? "statistically significant" : "not statistically significant"} (p = ${nist.comparisons.ndcgVsKeyword.p.toFixed(6)}). The paired Excluded@10 difference versus BM25 was ${excludedOutcome} (p = ${excludedP.toFixed(6)}). Full hierarchy ${nist.gateB.higherNdcgThanExact ? "outscored" : "did not beat"} exact matching on NDCG@10. That paired difference was ${hierarchyOutcome} (p = ${hierarchyP.toFixed(6)}).`,
  "",
  `**Reader gate ${readerGate.gate.passed ? "passed" : "failed"}.** The spent test reported ${(readerGate.precision * 100).toFixed(2)}% strict precision and ${(readerGate.recall * 100).toFixed(2)}% strict recall. Separately, dev2 recorded ${(reader.strict.precision * 100).toFixed(2)}% strict precision and ${(reader.strict.recall * 100).toFixed(2)}% strict recall on AI-drafted labels.`,
  `Chia's deterministic projected entity F1 was ${chia.deterministic.entities.f1.toFixed(3)}.`,
];
const keywordNdcg = nist.methods.find(({ id }) => id === "keyword").mean.ndcg10;
const fullNdcg = nist.methods.find(({ id }) => id === "full").mean.ndcg10;
const { ndcgVsKeyword } = nist.comparisons;
const pairs = snapshot.counts.eligible + snapshot.counts.needs_checking + snapshot.counts.ruled_out;
const forJudges = [
  "## For judges",
  "",
  `**Result.** Over ${nist.topics} NIST patient topics and ${count(nist.trials)} judged trials, ranking by the rule graph beat keyword search on NDCG@10 (${keywordNdcg.toFixed(3)} to ${fullNdcg.toFixed(3)}; paired p = ${ndcgVsKeyword.p.toFixed(4)}; ${ndcgVsKeyword.wins} topics better, ${ndcgVsKeyword.losses} worse, ${ndcgVsKeyword.ties} tied). These are development results on the 2021 pools; the 2022 topics were not used. Limits are listed below.`,
  "",
  "Run it with Node 22 and no data download or API key: `npm ci`, then `npm run judge`, then `npm run demo`. [JUDGE.md](JUDGE.md) has the step-by-step guide, every receipt with its source file, and the Relate capabilities used. [System card](docs/SYSTEM_CARD.md)",
  "",
  "| Criterion | Where it is answered |",
  "| --- | --- |",
  `| Relate and connected context | \`store/ariadne-registry-2021.rl\` holds ${count(judge.store.trials)} real trials, ${count(judge.store.criteria)} compiled rules and ${count(judge.store.concepts)} MeSH concepts in one Relate file. \`npm run judge\` opens it read-only and asks it Cypher. Every verdict in the app comes with the MeSH path that explains it and a "How Relate found this" panel with the Cypher. [How Ariadne uses Relate](#how-ariadne-uses-relate) |`,
  "| Functionality and completeness | Four screens (Patient, Check an AI, Trial team, Evidence), the command line and an MCP server run on the same graph. A browser test checks that the in-browser Relate and the native Relate return identical verdicts for every sample patient. |",
  `| Usefulness | A patient or a trial coordinator pastes a note and gets every trial as eligible, needs checking or ruled out, with the rule that decided it. When the note is silent the answer is needs checking, never a guess: of ${count(pairs)} breast-cancer trial and patient pairs in the snapshot diagnostic, ${count(snapshot.counts.ruled_out)} were ruled out by a written exclusion, ${count(snapshot.counts.needs_checking)} need checking and ${count(snapshot.counts.eligible)} were eligible. [Diagnostic](results/lockedout-2021.json) |`,
  "| Documentation and reproducibility | The three commands above need no data and no key. `npm run results:check` replays every reported number from the data. [Data and terms](DATA.md) · [Limits](EVALUATION.md) |",
  '| Creativity | Eligibility rules as three-valued logic over the MeSH hierarchy, so a silent note is "needs checking" and not a guess, and "what would change it" runs as rolled-back what-ifs. |',
];
const registryDemo = await read("registry-demo-2021");
const desktop = registryDemo.measurements.find(({ layout }) => layout === "desktop");
const phone = registryDemo.measurements.find(({ layout }) => layout === "phone");
const receipts = [
  "| Number | What it is | Recorded in |",
  "| --- | --- | --- |",
  `| **${keywordNdcg.toFixed(3)} to ${fullNdcg.toFixed(3)}** | NDCG@10 of keyword search and of ranking by the rule graph over ${nist.topics} NIST topics and ${count(nist.trials)} judged trials. Paired p = ${ndcgVsKeyword.p.toFixed(4)}; ${ndcgVsKeyword.wins} topics better, ${ndcgVsKeyword.losses} worse, ${ndcgVsKeyword.ties} tied. Development results on 2021. | [results/2021.json](results/2021.json) |`,
  `| **p = ${nist.comparisons.excludedVsKeyword.p.toFixed(3)}** | The paired difference in judged excluded trials in the top ten, against keyword search, is not statistically significant. We report it as it came out. | [results/2021.json](results/2021.json) |`,
  `| **${count(snapshot.counts.ruled_out)} / ${count(snapshot.counts.needs_checking)} / ${count(snapshot.counts.eligible)}** | Of ${count(pairs)} breast-cancer trial and patient pairs in the snapshot, ruled out by a written exclusion, needing a check because the note is silent, and eligible. | [results/lockedout-2021.json](results/lockedout-2021.json) |`,
  `| **${count(judge.store.trials)} trials, ${count(judge.store.criteria)} rules, ${count(judge.store.concepts)} concepts** | The contents of the committed Relate store, checked read-only against the data the app loads. | [results/judge-2021.json](results/judge-2021.json) |`,
  ...judge.cases.map(
    ({ label, eligible, needs_checking, ruled_out }) =>
      `| **${eligible} / ${needs_checking} / ${ruled_out}** | ${label}: eligible, needs checking, ruled out across the ${count(judge.store.trials)} trials, identical on a second run in a fresh graph. | [results/judge-2021.json](results/judge-2021.json) |`,
  ),
  `| **${count(desktop.firstResultMs)} ms desktop, ${count(phone.firstResultMs)} ms phone** | Time from navigation to the first trial card with ${desktop.trials} trials and a ${count(Math.round(registryDemo.seedGzipBytes / 1024))} KB gzipped seed, measured in a fresh Chromium. Accessibility violations across the four screens in that run: ${desktop.accessibility.reduce((sum, { violations }) => sum + violations, 0)}. | [results/registry-demo-2021.json](results/registry-demo-2021.json) |`,
  `| **${(readerGate.precision * 100).toFixed(1)}% precision, ${(readerGate.recall * 100).toFixed(1)}% recall** | The note reader on its single spent test. The reader gate ${readerGate.gate.passed ? "passed" : "failed"}. | [results/reader-2021.json](results/reader-2021.json) |`,
  `| **${chia.deterministic.entities.f1.toFixed(3)}** | Entity F1 of the deterministic rule compiler against the Chia annotations. | [results/chia.json](results/chia.json) |`,
];
{
  const markers = /<!-- judge-receipts:begin -->[\s\S]*?<!-- judge-receipts:end -->/;
  const text = (await readFile("JUDGE.md", "utf8")).replace(/\r\n/g, "\n");
  if (!markers.test(text)) throw new Error("Missing receipt markers in JUDGE.md");
  await writeFile(
    "JUDGE.md",
    text.replace(markers, ["<!-- judge-receipts:begin -->", ...receipts, "<!-- judge-receipts:end -->"].join("\n")),
  );
}
for (const file of ["README.md", "docs/devpost.md"]) {
  const prefix = file.startsWith("docs/") ? "../" : "";
  const metricLabels = { ndcg10: "NDCG@10", excluded10: "Excluded@10" };
  const text = (await readFile(file, "utf8")).replace(/\r\n/g, "\n");
  const markers = /<!-- scores:begin -->[\s\S]*?<!-- scores:end -->/;
  if (!markers.test(text)) throw new Error(`Missing scoreboard markers in ${file}`);
  const compilerScores = compiler
    ? [
        "### Historical offline compiler comparison",
        "",
        "This archived cache-only score used the compiler and validator before the scope and demographic fixes. Both arms re-ranked the same preregistered 2021 BM25 candidates. The model arm included deterministic fallback.",
        "",
        "| Arm | NDCG@10 | Excluded@10 |",
        "| --- | ---: | ---: |",
        ...[compiler.v1, compiler.v2].map(
          ({ name, mean }) => `| ${name} | ${mean.ndcg10.toFixed(6)} | ${mean.excluded10.toFixed(6)} |`,
        ),
        "",
        ...Object.entries(compiler.comparisons).map(
          ([metric, { p }]) => `Paired p for ${metricLabels[metric]} = ${p.toFixed(6)}.`,
        ),
        `The validator used deterministic fallback for ${compiler.validator.fallbacks} of ${compiler.validator.criteria} criteria. [Cache-only score artifact](${prefix}results/${compilerName}.json)`,
        "",
        ...(compiler.v2.mean.excluded10 > compiler.v1.mean.excluded10
          ? [
              "The model arm placed more judged excluded trials in the top ten. Ariadne uses deterministic rules in the app.",
            ]
          : []),
      ]
    : ["The preregistered offline compiler cohort is awaiting cache-only scoring."];
  const judgeMarkers = /<!-- judge:begin -->[\s\S]*?<!-- judge:end -->/;
  if (file === "README.md" && !judgeMarkers.test(text)) throw new Error("Missing judge markers in README.md");
  const withJudges =
    file === "README.md"
      ? text.replace(judgeMarkers, ["<!-- judge:begin -->", ...forJudges, "<!-- judge:end -->"].join("\n"))
      : text;
  await writeFile(
    file,
    withJudges.replace(
      markers,
      [
        "<!-- scores:begin -->",
        ...scores,
        "",
        `The earlier audited ranking failed Gate B. The updated development results and the historical reader decision are separate. [NIST benchmark output](${prefix}results/2021.json) · [Spent reader output](${prefix}results/reader-2021.json) · [Reader dev2 output](${prefix}results/reader-dev2-2021.json) · [Chia output](${prefix}results/chia.json)`,
        "",
        ...compilerScores,
        "<!-- scores:end -->",
      ].join("\n"),
    ),
  );
}
