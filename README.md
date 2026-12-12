# Ariadne

Trial listings describe eligibility in free text. Ariadne turns their rules into a graph and shows which rules the available evidence satisfies, conflicts with, or leaves open.

[Architecture](ARCHITECTURE.md) · [Public demo publishing steps](docs/PUBLISH.md) · [Submission draft](docs/devpost.md)

## Quick start for judges

### 1. In the browser, nothing to install

Open **<https://ariadne-trials.fly.dev/>** (or the copy on [GitHub Pages](https://lajwithsingh.github.io/ariadne/)). The note never leaves your browser.

1. Click **Try a sample patient**, then **Find trials**. All 500 trials come back as Eligible, Needs checking or Ruled out.
2. Click the **Ruled out** tab and open a trial. **Why** shows the rule, the MeSH path through the graph and the Cypher that found it.
3. Type `NCT00161291` in the filter and open it. In **Summary**, click **Does not** next to the heart attack: the trial moves from Ruled out to Needs checking, and the change is rolled back.
4. Click **Ask Ariadne** (top right) to ask questions. To use an AI model, open **Turn on AI answers with your own AI provider** and paste your own key.

### 2. On your computer

You need [Node 22](https://nodejs.org/) and git. No data download and no API key.

```sh
git clone https://github.com/lajwithsingh/ariadne
cd ariadne
npm ci
npm run judge
npm run demo
```

`npm run judge` checks the Relate store and the five sample patients and ends with `All checks passed.` `npm run demo` prints `Ariadne is at http://127.0.0.1:4174`: open that address and follow the browser steps above.

### 3. Ask questions in the terminal

This needs an [OpenRouter](https://openrouter.ai/) key. Copy `.env.example` to `.env` (`cp .env.example .env`, or `Copy-Item .env.example .env` in PowerShell) and set `ARIADNE_LLM_API_KEY` in it. Then run:

```sh
npm run ask -- --allow-remote
```

Type a question at `Ask Ariadne >` and press Enter, for example `Which trials rule out the recent heart attack patient, and why? Name two.` Type `exit` to stop. The model reaches the graph only through Ariadne's read-only MCP tools and never sees a patient note.

The full walkthrough, with what to expect at each step, is in [JUDGE.md](JUDGE.md).

<!-- judge:begin -->
## For judges

**Result.** Over 75 NIST patient topics and 26,162 judged trials, ranking by the rule graph beat keyword search on NDCG@10 (0.441 to 0.557; paired p = 0.0001; 50 topics better, 23 worse, 2 tied). These are development results on the 2021 pools; the 2022 topics were not used. Limits are listed below.

Run it with Node 22 and no data download or API key: `npm ci`, then `npm run judge`, then `npm run demo`. [JUDGE.md](JUDGE.md) has the step-by-step guide, every receipt with its source file, and the Relate capabilities used. [System card](docs/SYSTEM_CARD.md)

| Criterion | Where it is answered |
| --- | --- |
| Relate and connected context | `store/ariadne-registry-2021.rl` holds 500 real trials, 3,513 compiled rules and 10,635 MeSH concepts in one Relate file. `npm run judge` opens it read-only and asks it Cypher. Every verdict in the app comes with the MeSH path that explains it and a "How Relate found this" panel with the Cypher. [How Ariadne uses Relate](#how-ariadne-uses-relate) |
| Functionality and completeness | Four screens (Patient, Check an AI, Trial team, Evidence), the command line and an MCP server run on the same graph. A browser test checks that the in-browser Relate and the native Relate return identical verdicts for every sample patient. |
| Usefulness | A patient or a trial coordinator pastes a note and gets every trial as eligible, needs checking or ruled out, with the rule that decided it. When the note is silent the answer is needs checking, never a guess: of 20,000 breast-cancer trial and patient pairs in the snapshot diagnostic, 4,459 were ruled out by a written exclusion, 15,517 need checking and 24 were eligible. [Diagnostic](results/lockedout-2021.json) |
| Documentation and reproducibility | The three commands above need no data and no key. `npm run results:check` replays every reported number from the data. [Data and terms](DATA.md) · [Limits](EVALUATION.md) |
| Creativity | Eligibility rules as three-valued logic over the MeSH hierarchy, so a silent note is "needs checking" and not a guess, and "what would change it" runs as rolled-back what-ifs. |
<!-- judge:end -->

<!-- scores:begin -->
## Development results

**Gate B met on point estimates; the paired differences below are not both statistically significant.** Scores use the 2021 NIST judged pools.

| Method | NDCG@10 | Excluded@10 |
| --- | ---: | ---: |
| Keyword only (BM25) | 0.441 | 3.893 |
| Exact concept only | 0.554 | 3.547 |
| Full hierarchy (compiler v1) | 0.557 | 3.560 |

The paired NDCG@10 difference versus BM25 was statistically significant (p = 0.000100). The paired Excluded@10 difference versus BM25 was not statistically significant (p = 0.309635). Full hierarchy outscored exact matching on NDCG@10. That paired difference was not statistically significant (p = 0.639368).

**Reader gate failed.** The spent test reported 77.12% strict precision and 65.47% strict recall. Separately, dev2 recorded 84.31% strict precision and 61.87% strict recall on AI-drafted labels.
Chia's deterministic projected entity F1 was 0.210.

The earlier audited ranking failed Gate B. The updated development results and the historical reader decision are separate. [NIST benchmark output](results/2021.json) · [Spent reader output](results/reader-2021.json) · [Reader dev2 output](results/reader-dev2-2021.json) · [Chia output](results/chia.json)

### Historical offline compiler comparison

This archived cache-only score used the compiler and validator before the scope and demographic fixes. Both arms re-ranked the same preregistered 2021 BM25 candidates. The model arm included deterministic fallback.

| Arm | NDCG@10 | Excluded@10 |
| --- | ---: | ---: |
| Deterministic compiler | 0.667431 | 4.000000 |
| Model compiler with fallback | 0.691209 | 4.366667 |

Paired p for NDCG@10 = 0.205690.
Paired p for Excluded@10 = 0.086046.
The validator used deterministic fallback for 7454 of 21367 criteria. [Cache-only score artifact](results/compiler-v2-2021.json)

The model arm placed more judged excluded trials in the top ten. Ariadne uses deterministic rules in the app.
<!-- scores:end -->

## Try it

Use Node 22 and run these commands from the repository root.

```sh
npm ci
npm run judge
npm run demo
```

`npm run judge` needs no data download and no browser. It opens the committed Relate store read-only, checks that it matches the data the app loads, asks it a Cypher question, answers the five sample patients in rolled-back transactions, asks again in a fresh graph to confirm the answers repeat, and compares them with the answers recorded in [results/judge-2021.json](results/judge-2021.json). It finishes in seconds.

Open the local address printed by the server. The app ships with 500 real trials (breast, lung, colorectal and prostate cancer, diabetes, heart disease, stroke, kidney disease and lung disease) from the ClinicalTrials.gov snapshot of April 27, 2021, compiled into rules, and the MeSH 2025 vocabulary the note reader needs, so it works without any download. Patient notes are written by the project, because real patient notes cannot be published. `npm run demo:fixture` runs the four-trial test fixture. [Data and setup](DATA.md) · [Desktop and phone measurements](results/registry-demo-2021.json)

- **Patient** opens the rule proof, animates its MeSH path, and verifies a hypothetical confirmation before showing **One fact away**. The plain-language and clinical views share the same proof. The calendar rechecks time limits and the print control produces a one-page shortlist.
- **Check an AI** checks eligibility and factual claims against the in-memory patient graph. A local assistant can use the same tools through MCP. [MCP walkthrough](docs/MCP.md)
- **Trial team** ranks sole blockers and matching exclusions, compares historical peers, and shows synthetic cases on the clinic board. Narrowing a rule recalculates outcomes in temporary transactions.
- **Evidence** shows the development benchmarks, the historical snapshot scope, and changes between verified Aura captures of the same condition. [Snapshot analysis](results/lockedout-2021.json) · [Aura setup](docs/AURA.md)

## Architecture at a glance

```mermaid
flowchart LR
  subgraph offline["Built once, offline"]
    CT["ClinicalTrials.gov<br/>criteria text"] --> COMP["Rule compiler<br/>(deterministic)"]
    MESH["MeSH 2025<br/>hierarchy"] --> STORE
    COMP --> STORE[("Relate store<br/>.rl file")]
  end
  subgraph device["On the device, per note"]
    NOTE["Patient note<br/>(never stored)"] --> READER["Note reader<br/>concepts, certainty, dates"]
    READER --> PG["Patient graph<br/>in a transaction"]
    STORE --> PG
    PG --> EVAL["Evaluator<br/>true / false / unknown"]
    EVAL --> OUT["Verdict + proof<br/>eligible / needs checking / ruled out"]
    PG -. "rolled back" .-> GONE(("nothing<br/>kept"))
  end
```

The same code runs in two places. The browser runs Relate as WebAssembly in a worker, so a note never leaves the tab. Node runs the native Relate store for the tests, the benchmark, the command line and the MCP server, and the repository checks that both give identical verdicts for every sample patient.

### The graph

```mermaid
flowchart LR
  P(["Patient"]) -- HAS --> C1["Concept<br/>Myocardial Infarction"]
  C1 -- BROADER --> C2["Concept<br/>Heart Diseases"]
  C2 -- BROADER --> C3["Concept<br/>Cardiovascular Diseases"]
  T(["Trial"]) -- EXCLUDES --> CR["Criterion"]
  CR -- ROOT --> E["Expr<br/>AND / OR / NOT"]
  E -- ARG --> A["Atom<br/>the rule's own wording"]
  A -- CONCEPT --> C3
  T -- STUDIES --> C4["Concept<br/>the trial's condition"]
```

`Trial` links to its `Criterion` nodes with `REQUIRES` for inclusion lines and `EXCLUDES` for exclusion lines. Drug names reach their class through `IS_A_CLASS`. A verdict is the three-valued evaluation of the expression tree over the paths that Relate returns, and the proof is those paths.

### One worked example

| Step | What happens |
| --- | --- |
| Note | "A 62-year-old woman with operable breast cancer. She had a myocardial infarction two months ago. She denies diabetes." |
| Facts | Breast Neoplasms (present), Myocardial Infarction (present, two months before the note), Diabetes Mellitus (absent) |
| Rule | A trial excludes "History of myocardial infarction within 6 months" |
| Path | Myocardial Infarction reaches the rule's concept over `BROADER*0..3`, and the note's date falls inside the six-month window |
| Verdict | Ruled out, with the rule's wording, the note's sentence and the path |

Click **Try a sample patient** on the app's Home page to see this one. Every verdict has a "How Relate found this" panel with the Cypher and the number of paths it returned.

### What keyword search cannot do

| The question | Keyword search | Ariadne |
| --- | --- | --- |
| "She denies heart disease." | Matches "heart disease" and surfaces the wrong trials. | Reads the denial, so a heart disease rule does not exclude her. |
| A recent heart attack and a rule about cardiovascular disease | No shared word, no match. | Follows MeSH up to Cardiovascular Diseases and applies the exclusion. |
| The note does not mention a rule | No signal either way. | "Needs checking", with the rule named. |
| "Why was this ruled out?" | A relevance score. | The rule, the note's sentence and the graph path. |
| Where does the note go? | Often to a server. | Nowhere. |

The measured comparison with a BM25 keyword baseline, including where Ariadne does not win, is in the generated results above and in [Evaluation limits](EVALUATION.md).

### Repository map

| Path | What is in it |
| --- | --- |
| `src/core` | Note reader, rule compiler, three-valued evaluator, ranker, MeSH graph |
| `src/store` | Relate schema, loaders, the evidence Cypher, the `.rl` writer and the read-only verifier |
| `src/web` | The browser app, the worker and the service worker |
| `src/mcp` | A local read-only MCP server (`npm run mcp`) that lets an agent query the graph. The web app does not use it; its optional AI answers are in `src/web/ai.ts` |
| `src/bench` | The NIST 2021 benchmark, the reader and Chia checks, and the optional model runs |
| `src/cli` | `npm run` entry points: judge, verify-store, release, export-demo, aura |
| `store/` | The committed Relate store judges can open |
| `results/` | Every reported number as a JSON file, regenerated by scripts |
| `e2e/`, `tests/` | Browser tests (desktop and phone, accessibility scans) and unit tests |
| `docs/adr/` | The design decisions: offline compilation, three-valued logic, judged-pool re-ranking, transient patient evidence |

`npm run check` runs lint, formatting, types, every unit test with a coverage gate and a duplicate-code check. `npm run results:check` replays every reported number from the downloaded data in a clean copy.

## How it works

The offline compiler turns registry criteria into Boolean expressions. The reader identifies concepts, certainty, dates and measurements in the note. Relate finds the evidence paths. The evaluator applies three-valued logic, and the ranker combines the verdict with topical relevance. The app opens the exact rule and the facts behind each decision. [Architecture](ARCHITECTURE.md)

### What Relate does

- Cypher queries follow MeSH hierarchy and drug-class relationships to find patient evidence for rule atoms.
- Transactions load a temporary patient graph, read the proof, and roll back.
- The browser runs Relate WASM in a dedicated worker. The service worker caches the app for offline use.

### How Ariadne uses Relate

- **Mode:** single file for the store judges inspect, in memory for the app and the benchmark, a directory for local builds.
- **Why:** the single file `store/ariadne-registry-2021.rl` is the persistent, hashable copy of the graph that the app loads. Notes are only ever loaded in an in-memory transaction that rolls back, so no patient data is ever stored. The browser runs the same graph and queries in Relate WASM.
- **What the graph models:** MeSH concepts linked by `BROADER` and drug-class edges; trials that study concepts; each eligibility criterion as a tree of expression and atom nodes that point at concepts. A patient fact reaches a rule through a path over `BROADER`, and that path is the explanation.

| Mode | Use |
| --- | --- |
| Single file `store/ariadne-registry-2021.rl` | The persistent graph of 500 real trials, 3,513 criteria and 10,635 MeSH concepts, for judges to inspect |
| In-memory browser WASM | Private note analysis in the app |
| In-memory Node store | Tests and the benchmark over all 48,714 trials of the snapshot |
| Directory store | Local registry builds and CLI inspection |

### Where the data lives

- `store/ariadne-registry-2021.rl` is the Relate store. Run `npm run verify:store` to open it read-only and check that it holds the same trials, criteria and MeSH links as `web/data/registry-2021.json`, the data the app loads. The two builds differ in file bytes, so the check compares content, not a hash.
- `web/data/registry-2021.json` is the browser copy of the same slice. `npm run release` also writes a fresh single-file store with a manifest, checksums and dependency SBOM. [Release and publishing steps](docs/PUBLISH.md)
- The benchmark runs over the full snapshot, which `node tools/fetch-data.mjs data` downloads. [Data setup](DATA.md)

### Keys and models

**AI answers in the app (optional).** Open **Ask Ariadne**, open **Turn on AI answers**, choose a provider (OpenRouter, OpenAI, Anthropic, Google Gemini, Groq, Mistral, DeepSeek or a local Ollama model), check the model name and paste your own key. Typed questions then go from your browser tab straight to that provider. It receives your question, the verdicts, the trials' rule text and the names of the facts Ariadne read; it never receives the note's text, and it never changes a verdict. The key stays in the tab's memory only. The recorded demo used OpenRouter with `deepseek/deepseek-v4.1-flash-1017`. Without a key, Ask Ariadne answers a fixed set of questions with no AI.

**Terminal assistant (optional).** Copy `.env.example` to `.env` in the project folder and set `ARIADNE_LLM_API_KEY` to an OpenRouter key; `.env` is ignored by git. Then run `npm run ask -- --allow-remote "your question"`.

The app, `npm run demo` and `npm run verify:store` need no API key. Only the optional commands call a model, namely `npm run ask` (an assistant that answers questions through the MCP tools, which never receives a note) and the live agent and claims runs: the provider is OpenRouter, the model `deepseek/deepseek-v4.1-flash-1017`, and a judge enters their own key as `ARIADNE_LLM_API_KEY` in the environment. [Agent setup](docs/AGENT.md)

## Evaluation protocol and limits

The NIST development evaluation re-ranks judged trial pools. BM25 indexes the available judged registry corpus for that split. Excluded@10 represents the number of judged excluded trials in the top ten, and NDCG@10 measures graded relevance across those positions. Gate B requires a lower Excluded@10 than BM25 and better NDCG@10 than exact concept matching. The reader gate uses strict asserted-concept matching.

Reference labels used for reader development are AI-drafted reference labels, not clinician-reviewed. The held-out NIST benchmark requires a separately approved freeze. Both demo modes use the deterministic compiler and synthetic sample patients. [Data and evaluation commands](DATA.md)

The snapshot analysis scans the full registry for breast-neoplasm trials and uses in-scope 2021 development notes. Compound restrictions and patient facts can remain unresolved. Treat those counts as an engine diagnostic for that condition. The paired agent and chatbot harnesses passed synthetic mocks. Live benchmark measurements, the held-out benchmark and the Chia model comparison remain pending. [Evaluation protocol](EVALUATION.md) · [Security and privacy](SECURITY.md)

Preview the model benchmarks with `npm run agent -- --dry-run` and `npm run claims -- --dry-run`. Both work offline without a key. Choose and commit the provider and pinned model before a live run. Hosted calls require explicit opt-in and use only registered public development inputs. [Agent setup](docs/AGENT.md) · [Chatbot setup](docs/CLAIMS.md)

## Sources and terms

- NIST TREC Clinical Trials supplies the evaluation topics and judgments. [NIST track data](https://trec.nist.gov/data/trials.html)
- ClinicalTrials.gov supplies the historical study records. [ClinicalTrials.gov terms](https://clinicaltrials.gov/terms-conditions)
- The US National Library of Medicine supplies MeSH. [NLM MeSH terms](https://www.nlm.nih.gov/databases/download/terms_and_conditions_mesh.html)
- Chia provides annotated eligibility criteria for compiler evaluation. [Chia release](https://doi.org/10.6084/m9.figshare.11855817.v2)

The demo fonts are Inter and JetBrains Mono, distributed with their SIL Open Font License files in [web/fonts](web/fonts).

## AI use

Claude wrote the first versions of the readers, graph loaders, ranking, scoring and demo. Claude also drafted reference labels and independently audited benchmark reports and code. Codex developed and tested the compiler, evaluator, benchmarks, and browser demo. DeepSeek generated rules in the offline compiler pilot and cohort through OpenRouter. The paired report records validation and deterministic fallback.

Ariadne explains trial rules. It is not medical advice.
