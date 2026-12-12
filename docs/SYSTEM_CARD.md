# Ariadne system card

## What it is

Ariadne reads the free-text eligibility rules of clinical trials, compiles them into Boolean expressions over MeSH concepts, and stores them as a graph in Relate. For a note it reports each trial as eligible, needs checking or ruled out, and shows the rule and the MeSH path behind the verdict.

## Who it is for

- A patient or a trial coordinator who wants to see why a trial may or may not fit a note.
- A trial team that wants to see which exclusion rules rule out the most patients.
- A developer or an agent that needs to check an eligibility claim against the rules. The MCP server exposes read-only tools for that.

It is not a medical device and gives no medical advice. A clinician or the trial team decides eligibility.

## How it decides

- **Reader:** a rule-based reader finds conditions, drugs, certainty (present, absent, possible, past, family), dates and measurements in a note. It uses no language model.
- **Compiler:** a deterministic compiler turns each criterion into an expression over concepts. The app uses only the deterministic compiler.
- **Evaluator:** three-valued logic (true, false, unknown) over the evidence paths that Relate returns. An unknown input never becomes an eligible verdict.
- **Ranker:** BM25 text relevance, study relevance and the verdict.

## Data

- **Trials:** public study records from the ClinicalTrials.gov snapshot of April 27, 2021. The app ships 500 trials across nine conditions (breast, lung, colorectal and prostate cancer, diabetes, heart disease, stroke, kidney disease, lung disease); the benchmark uses all 48,714 trials of that snapshot.
- **Vocabulary:** MeSH 2025 from the U.S. National Library of Medicine.
- **Evaluation:** TREC Clinical Trials 2021 patient topics and relevance judgments from NIST, used for development. The 2022 topics were not used for any tuning.
- **Patient notes:** the sample notes in the app are written by the project. No real patient note is stored or published, and a pasted note stays on the device.

## AI use

- **Claude** wrote the first versions of the readers, graph loaders, ranking, scoring and demo, drafted reference labels, and audited benchmark reports and code.
- **Codex** developed and tested the compiler, evaluator, benchmarks and browser demo.
- **DeepSeek**, through OpenRouter, generated rules in the offline compiler pilot and in the live agent and claims runs. The app decides every verdict with the graph. Only if a user turns on AI answers in Ask Ariadne with their own key does a typed question go to the provider they chose, with the verdicts, rule text and fact names but never the note text. A judge who wants to repeat the live runs supplies their own key as `ARIADNE_LLM_API_KEY`. [Agent setup](AGENT.md)

## Measured behaviour

The receipts in [JUDGE.md](../JUDGE.md) list every reported number and the file it comes from. In short:

- Ranking by the rule graph beats keyword search on NDCG@10 on the 2021 development pools. The difference in judged excluded trials in the top ten is not statistically significant.
- The reader gate failed on its single spent test. The reference labels were drafted by AI and were not reviewed by clinicians.
- Chia entity F1 for the deterministic compiler is low.

## Known limits

- Coverage is limited to what the reader and compiler understand. Compound clinical qualifications can remain unresolved and then give "needs checking".
- Verdicts reflect a registry snapshot from 2021. Trial status and wording have changed since.
- The shipped app holds 500 trials, so it does not search the whole registry.
- The shipped sample patients cover breast cancer, heart disease, kidney disease and stroke. Behaviour on other conditions is not measured.

## Privacy and security

A note is processed in the browser tab or the local process and is loaded only into an in-memory graph inside a transaction that rolls back. The page makes no network request after a note is entered, and the privacy counter in the app shows this. [Security notes](../SECURITY.md)
