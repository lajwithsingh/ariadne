# For judges

**The claim.** Ariadne turns the free-text eligibility rules of clinical trials into a graph in Relate. A note goes in, and every trial comes out as eligible, needs checking or ruled out, with the rule and the MeSH path that decided it. When a note is silent, the answer is "needs checking", never a guess.

Ariadne is a TypeScript app that runs Relate natively in Node and as WebAssembly in the browser. The store judges inspect is one `.rl` file. Built for the Relate by Neo4j hackathon.

## The five-minute path

Use Node 22. No data download and no API key are needed.

1. `npm ci`
2. `npm run judge`. It opens `store/ariadne-registry-2021.rl` read-only, checks that it matches the data the app loads, asks it a Cypher question, answers the five sample patients in rolled-back transactions, asks again in a fresh graph to confirm the answers repeat, and compares them with the recorded answers. Expect `All checks passed.`
3. `npm run demo`, then open the printed address. Click **Sample case 1** and **Find trials**. Open any trial: the **Why** tab shows the rule, the MeSH path and a **How Relate found this** panel with the Cypher. The **Rehearse** tab flips a fact to Has or Denies and shows the verdicts move, in a transaction that rolls back.
4. Paste your own note on the Patient screen. The facts read from it appear beside the note as you type, and nothing leaves the computer.
5. Optional: `npm run check` runs the whole test suite, and `npm run results:check` replays every reported number from the downloaded data.

## The receipts

Every number below is generated from the file in the last column. Nothing is typed by hand.

<!-- judge-receipts:begin -->
| Number | What it is | Recorded in |
| --- | --- | --- |
| **0.441 to 0.557** | NDCG@10 of keyword search and of ranking by the rule graph over 75 NIST topics and 26,162 judged trials. Paired p = 0.0001; 50 topics better, 23 worse, 2 tied. Development results on 2021. | [results/2021.json](results/2021.json) |
| **p = 0.310** | The paired difference in judged excluded trials in the top ten, against keyword search, is not statistically significant. We report it as it came out. | [results/2021.json](results/2021.json) |
| **4,459 / 15,517 / 24** | Of 20,000 breast-cancer trial and patient pairs in the snapshot, ruled out by a written exclusion, needing a check because the note is silent, and eligible. | [results/lockedout-2021.json](results/lockedout-2021.json) |
| **500 trials, 3,513 rules, 10,635 concepts** | The contents of the committed Relate store, checked read-only against the data the app loads. | [results/judge-2021.json](results/judge-2021.json) |
| **1 / 398 / 101** | Synthetic case · Recent heart attack: eligible, needs checking, ruled out across the 500 trials, identical on a second run in a fresh graph. | [results/judge-2021.json](results/judge-2021.json) |
| **1 / 410 / 89** | Synthetic case · No cardiac history: eligible, needs checking, ruled out across the 500 trials, identical on a second run in a fresh graph. | [results/judge-2021.json](results/judge-2021.json) |
| **1 / 410 / 89** | Synthetic case · Screening follow-up: eligible, needs checking, ruled out across the 500 trials, identical on a second run in a fresh graph. | [results/judge-2021.json](results/judge-2021.json) |
| **0 / 434 / 66** | Synthetic case · Diagnosis review: eligible, needs checking, ruled out across the 500 trials, identical on a second run in a fresh graph. | [results/judge-2021.json](results/judge-2021.json) |
| **0 / 339 / 161** | Synthetic case · Kidney disease and stroke: eligible, needs checking, ruled out across the 500 trials, identical on a second run in a fresh graph. | [results/judge-2021.json](results/judge-2021.json) |
| **5,291 ms desktop, 5,767 ms phone** | Time from navigation to the first trial card with 500 trials and a 1,417 KB gzipped seed, measured in a fresh Chromium. Accessibility violations across the four screens in that run: 0. | [results/registry-demo-2021.json](results/registry-demo-2021.json) |
| **77.1% precision, 65.5% recall** | The note reader on its single spent test. The reader gate failed. | [results/reader-2021.json](results/reader-2021.json) |
| **0.210** | Entity F1 of the deterministic rule compiler against the Chia annotations. | [results/chia.json](results/chia.json) |
<!-- judge-receipts:end -->

## How it uses Relate

- **Mode:** single file (`.rl`) for the store judges inspect, in memory for the app, tests and benchmark, a directory for local builds.
- **Why this mode:** the `.rl` file is a persistent copy of the graph the app loads, so a judge can open it, hash it and re-run queries against it. A note is only ever loaded into an in-memory patient graph inside a transaction that rolls back, so no patient data is stored.
- **What the graph models:** MeSH concepts linked by `BROADER` and drug-class edges; trials that `STUDIES` concepts; each criterion as a tree of expression and atom nodes that point at concepts. A fact in the note reaches a rule through a path over `BROADER`, and that path is the explanation.

The Relate capabilities it uses:

| Relate capability | What Ariadne does with it | In the source |
| --- | --- | --- |
| Cypher variable-length paths | `BROADER*0..3` walks from each fact in the note up the MeSH hierarchy to the concepts a rule mentions. The same query is shown in the app. | [`src/store/cypher.ts`](src/store/cypher.ts), [`src/store/queries.ts`](src/store/queries.ts) |
| Transactions with rollback | The note becomes a patient graph, the proof is read, and the transaction rolls back. Rehearse and the trial team's rule what-ifs work the same way. | [`src/web/engine.ts`](src/web/engine.ts), [`src/mcp/server.ts`](src/mcp/server.ts) |
| WebAssembly in a worker | The same graph and queries run in the browser tab, off the main thread. A test checks that browser and native Relate return identical verdicts for every sample patient. | [`src/store/wasm.ts`](src/store/wasm.ts), [`src/web/worker.ts`](src/web/worker.ts) |
| Single-file `.rl` | The release store, written from the registry data and opened read-only by the judge command. | [`src/store/node.ts`](src/store/node.ts), [`src/store/verify.ts`](src/store/verify.ts), [`src/cli/release.ts`](src/cli/release.ts) |
| Read-only open | The verify command and the MCP server open stores without write access. | [`src/store/verify.ts`](src/store/verify.ts), [`src/mcp/server.ts`](src/mcp/server.ts) |
| Constraints and indexes | Unique ids for concepts, trials, criteria, expressions and atoms, plus indexes on the trial of each expression and atom. | [`schema/schema.cypher`](schema/schema.cypher) |
| Full-text indexes | The keyword baseline in the benchmark searches trial text and concept names. | [`schema/schema.cypher`](schema/schema.cypher) |
| MCP, read-only | An optional local server (`npm run mcp`, not part of the web app) lets an agent check eligibility and claims against the graph with tools annotated read-only. | [`src/mcp/server.ts`](src/mcp/server.ts), [`docs/MCP.md`](docs/MCP.md) |
| Aura push and pull | Seeds the registry graph into Aura and pulls a condition's slice to the device through the Relate CLI. The code and a dry run exist. A live run needs the owner's Aura credentials and has not been recorded here. | [`src/cli/aura.ts`](src/cli/aura.ts), [`docs/AURA.md`](docs/AURA.md) |

The graph is persisted in one store:

| Store | What it holds |
| --- | --- |
| [`store/ariadne-registry-2021.rl`](store/ariadne-registry-2021.rl) | The registry slice the app loads: trials, compiled rules and MeSH links, with no patient data. `npm run verify:store` checks it against `web/data/registry-2021.json`. |

## Limits, stated plainly

- The app holds 500 real trials across nine conditions so that the first result appears in about five to seven seconds on a laptop. The benchmark runs over all 48,714 trials of the April 2021 snapshot in Node. A single store of the full snapshot is not built.
- Patient notes are synthetic. Real patient notes cannot be published.
- The reader gate failed on its single spent test, the reference labels were drafted by AI and not reviewed by clinicians, and the paired Excluded@10 difference against keyword search is not statistically significant. The receipts show each of these.
- Ariadne explains trial rules. It is not medical advice.

More: [README](README.md) · [Evaluation limits](EVALUATION.md) · [Data and terms](DATA.md) · [System card](docs/SYSTEM_CARD.md) · [Architecture](ARCHITECTURE.md)
