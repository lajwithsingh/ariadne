# For judges

**The claim.** Ariadne turns the free-text eligibility rules of clinical trials into a graph in Relate. A note goes in, and every trial comes out as eligible, needs checking or ruled out, with the rule and the MeSH path that decided it. When a note is silent, the answer is "needs checking", never a guess.

Ariadne is a TypeScript app that runs Relate natively in Node and as WebAssembly in the browser. The store judges inspect is one `.rl` file. Built for the Relate by Neo4j hackathon.

## Step by step from the command line

No install at all: open the live app at <https://ariadne-trials.fly.dev/> (Fly.io) or <https://lajwithsingh.github.io/ariadne/> (GitHub Pages). The steps below run everything on your own computer.

**1. Get the code.** You need Node 22 and git.

```
git clone https://github.com/lajwithsingh/ariadne
cd ariadne
npm ci
```

**2. Check the Relate store.** No data download and no API key.

```
npm run judge
```

It opens `store/ariadne-registry-2021.rl` read-only, checks that it matches the data the app loads, asks it a Cypher question, answers the five sample patients in transactions that roll back, asks again in a fresh graph to confirm the answers repeat, and compares them with the recorded answers. It ends with `All checks passed.`

**3. Open the app.**

```
npm run demo
```

Open the address it prints, `http://127.0.0.1:4174`.

1. On **Patient**, click a sample such as **Recent heart attack**, then **Find trials**. Every one of the 500 trials gets a verdict: Eligible, Needs checking or Ruled out.
2. Click the **Ruled out** tab and open a trial. **Summary** says why. **Why** shows the rule, the MeSH path through the graph and a **How Relate found this** panel with the Cypher.
3. In **Summary**, click **Does not** next to the heart attack. The trial moves from Ruled out to Needs checking, and the change rolls back in a Relate transaction.
4. **Closest to eligible** lists the trials one question away. **Ask about these next** lists the missing facts that keep the most trials open.
5. **Check an AI** → **Fill in an example** → each claim of a chatbot's answer is Verified, Contradicted or Unverifiable against the same rules.
6. Paste your own note on **Patient**. The facts read from it appear as you type, and the note never leaves the computer.

**4. Ask Ariadne questions in plain English.** Optional; this needs a model key.

In the app, click **Ask Ariadne**, open **Turn on AI answers with your own AI provider**, choose a provider (OpenRouter, OpenAI, Anthropic, Gemini, Groq, Mistral, DeepSeek or a local Ollama) and paste your key. The key stays in the page and is sent only to that provider. The model gets the verdicts and rule names, never the note.

From the terminal, copy `.env.example` to `.env` and set `ARIADNE_LLM_API_KEY` to an OpenRouter key. Then start a question prompt:

```
npm run ask -- --allow-remote
```

Type a question at `Ask Ariadne >` and press Enter. Ask as many as you like, and type `exit` to stop. The model (`deepseek/deepseek-v4.1-flash-1017` unless you set `ARIADNE_LLM_MODEL`) reaches the graph only through Ariadne's read-only MCP tools, and each answer lists the tools it called. Questions to try:

- `Which trials rule out the recent heart attack patient, and why? Name two.`
- `Which missing facts would open the most trials for the kidney disease and stroke patient?`
- `Is the no cardiac history patient eligible for NCT00161291? Show the rule.`

For a single question: `npm run ask -- --allow-remote "your question"`.

**5. Run the tests and replay the numbers.** Optional.

```
npm run check
npm run results:check
```

`npm run check` runs lint, types, every unit test with a coverage gate and a duplicate-code check. `npm run results:check` replays every reported number from the downloaded data in a clean copy (see [DATA.md](DATA.md) for the download).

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
