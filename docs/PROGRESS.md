# PROGRESS

The project's memory. Every agent session reads this first and updates it last
(the agents' memory protocol). Newest entries go at the top of each list. Keep entries short
and factual: what changed, where, what was tested, what is next.

## Work package board

Release audit remediation covers WP2–3 and WP5–15. The earlier Gate B failure
is preserved in the audit history. The spent reader gate remains failed and the
2022 benchmark still requires owner approval.

The live benchmarks await the owner's provider and model selection. The owner
controls live calls, Aura verification, recording, and publication.

One row per work package. Claim a package (status `in progress` + your session name)
in its own commit **before** writing code; if another session holds it, stop and ask.

| WP | Title | Status | Session | Last commit | Notes |
| --- | --- | --- | --- | --- | --- |
| WP0 | Setup, layout, data | done | codex-lead | `170a109` | Local data verified. Node 22 checks pass. |
| WP1 | Medical knowledge | done | codex-lead | `4eb36ba` | Audited snapshot-wide supplementary vocabulary and 2021 dictionary noise. |
| WP2 | Compiler v1, deterministic | in progress | codex-lead | `cca62bd` | Scoped restrictions require affirmative evidence. Unparsed combined findings stay unknown. Atom labels score a separate diagnostic. |
| WP3 | Compiler v2, model-assisted + Chia | in progress | codex-lead | `318c97d` | The archived cache-only model arm increased Excluded@10. The current app uses deterministic rules. The Chia model arm is unmeasured. |
| WP4 | Patient timeline reader | gate failed | codex-lead | `4eb36ba` | Reader audit fixes tested on synthetic sentences and reported on dev and dev2. Request fresh gate labels only after dev2 strict recall reaches 80%. |
| WP5 | Store + three-valued evaluator | done | codex-lead | `2fac427` | Clinical qualifiers and restricted registry demographics require affirmative evidence. |
| WP6 | Ranking + NIST run (GATE) | in progress | codex-lead | `1ad780c` | The current 2021 development run passes numerical Gate B. The earlier failure remains in the audit. Neither paired gate improvement was statistically significant. Freeze and 2022 require approval. |
| WP7 | S1 route to a trial | done | codex-lead | `880a731` | Alternative leaves are considered in a bounded search. Complete hypothetical routes are checked with rollback. |
| WP8 | S2 AI fact-check | in progress | codex-lead | `d7b8be7` | Claim scope, chatbot dry run, synthetic mock and provider formats verified locally. Live measurements await the owner. |
| WP9 | Trial-team side | in progress | codex-lead | `f518fb6` | Costs, narrowing, the synthetic clinic board and real historical peers work in the app. The local CLI has a 2021 development mode. |
| WP10 | S3 locked out | done | codex-lead | `9010b02` | Reproducible full-snapshot breast-neoplasm analysis on in-scope 2021 development notes. Evidence displays its scope and caveats. |
| WP11 | Web app | done | codex-lead | `1ad780c` | The fixture and historical suites pass. Every shipped historical case has Node/WASM ranking and verdict parity. |
| WP12 | MCP server | done | codex-lead | `1eefd4a` | Read-only tools enforce input limits, safe lookup errors and transaction rollback. The hosted assistant guide uses labelled synthetic patients. |
| WP13 | Aura seed / pull / diff | in progress | codex-lead | `880a731` | Pull integrity uses authoritative source evidence. Diff accepts two same-condition captures. Live verification requires the owner's instance. |
| WP14 | Agent with and without Ariadne | in progress | codex-lead | `d7b8be7` | Both arms use the registered provider, pinned model and final response contract. Local mocks verify Anthropic tool follow-ups and truncation. |
| WP15 | Release | in progress | codex-lead | `1ad780c` | Windows clean replay passed. Submission and recording instructions are current. Publishing, recording, hosted incognito and the other OSes remain pending. |

Statuses: `not started` · `in progress` · `blocked (reason)` · `gate failed` · `done`.

## What already exists

Read `docs/CODEMAP.md` for existing files and exported functions before adding code.

- Readers: `src/core/text.ts`, `mesh.ts`, `trials.ts` and `patient.ts` handle text, MeSH, trial XML
  and TREC topics.
- Graph: `src/store/schema.ts` and `schema/schema.cypher`, `src/store/load.ts`, `src/store/queries.ts`,
  with native and WASM adapters in `src/store/`.
- WP5 core evaluator: `src/core/evaluator/` implements Strong Kleene logic and grounded atomic
  proofs. `prepareStoredTrials` loads a pool's rule trees before the patient transaction and
  evaluates each patient with fresh graph evidence. Migration 002 adds compiled graph identities
  and trial-owner indexes.
- MeSH projects anatomy, diagnostic and treatment procedures, and drug-class edges from PA fields
  and published chemical trees. Browser seed export uses the same audited dictionary as Node.
- Compiler v1 and the versioned Zod contracts live in `src/core/compiler/` and `src/core/contracts.ts`.
  Run `npm run parser:2021` for independent atom scoring. The `--diagnostics` mode uses agent-written labels.
- `npm run compile` generates the local deterministic 2021 rules and a provenance report. The
  offline validator and cache accept only source-grounded expressions. `npm run chia` grades v1.
- `readPatientGraph` builds timestamped facts from verbatim matches. `npm run reader:2021` scores
  the development set against AI-drafted reference labels, not clinician-reviewed.
- Scoring: `src/core/bm25.ts`, `rank.ts` and `metrics.ts` handle keyword scores, ranking and TREC metrics.
- WP6 uses compiled verdicts and hierarchical study relevance in the ranker. The browser and
  2021 benchmark use the same graph evidence query and no longer use flat eligibility evidence.
- CLI: `src/bench/data.ts` streams the judged catalog, `src/bench/freeze.ts` gates holdout access,
  `src/cli/bench.ts` runs the benchmark and `src/cli/export-demo.ts` builds a demo seed.
- Browser: `src/web/main.ts`, `web/` (Relate WASM, rolled-back note, path explanations).
- Data: `tools/fetch-data.mjs` and `tools/data-sources.json` handle TREC, the snapshot, MeSH and
  pinned Chia archives. `npm run data:verify` checks the local manifest and trial coverage. See `DATA.md`.

## Decisions

- WP8 and WP14 use one registered provider session and the compiler's shared cost
  journal. Hosted calls require explicit opt-in and the pinned public 2021 trial
  catalog, judgments and topic text. Approved synthetic fixtures also work with
  the provider adapters. Real notes stay on-device.
- Dry runs estimate every potential attempt using the operator's conservative
  provider price ceiling. Live reports are separate by registration hash, which
  incorporates the endpoint, pinned provider model, prompt and sample. A
  provider's missing billed cost leaves the full per-attempt reservation charged.
- Treat the frozen 50-criterion parser labels as development for future compiler v2 evaluation.
  Preserve their bytes and the first deterministic report.
- `config/model-cohort-2021.json` fixes the 30 topic IDs and SHA-256 selection rule before
  any model calls. Each arm uses the same reader and the same 25 judged candidates per topic,
  selected by BM25 with trial-ID tie breaks. The full pools are too large to compile one rule
  at a time. The comparison is distinct from Gate B.
- For Gate B reporting, show the paired comparisons. Use the smallest study weight within
  0.0001 NDCG@10 of the best fixed-grid result. This avoids using a larger hierarchy signal
  to chase a change below the displayed four-decimal precision.
- Sample the 2021 ranking errors by ascending SHA-256 of seed `ariadne-nist-errors-v2` and
  topic/trial IDs, separately for each error class. Report population cause counts first.

- WP6 defines Gate B as lower mean excluded@10 than keyword and higher mean NDCG@10
  than exact-concept eligibility. The comparison uses the same judged registry pool and
  the same tuned topical weight for exact and full.
- The reader projects the MeSH 2025 monosaccharide branch for measurements. It uses the
  existing numeric parser for grouped cell counts. Blood pressure pairs retain separate
  systolic and diastolic values. A rule stating only a generic pressure threshold leaves
  an unspecified axis unresolved for a paired reading.
- Keep the old polysaccharide prefix `D09.698` out of the analyte set. Heparin is a
  treatment term in the supported drug projection. A bare medication mention can be read,
  and an explicit treatment discussion does not establish administration.
- Chia's partition uses the first byte of SHA-256 of the UTF-8 seed
  `ariadne-chia-trial-split-v1` immediately followed by the registry trial ID. Values below
  204 assign the entire trial to development. The partition hashes cover sorted IDs
  joined by LF with a final LF. Development is
  `cea82efd2d6e4ce6ac532c8cd93af00aba27f0b40a28a2a99226aae6ecab2312`.
  Held-out is `4b48dace61ec174fb1e488d1e4259de43d2189061863f22cf67a0521d3abeb48`.

- The independent WP2 parser report will use maximum one-to-one matching per criterion and field.
  The strict score requires identical verbatim spans and equal canonical field values. The
  secondary overlap score requires intersecting spans and equal canonical field values. Report
  both with expected counts. Report the window field as counts only. Preserve the first report
  and reclassify these labels as development if compiler changes are made from its errors.

- 2026-12-11 — WP5 uses the requested three-state policy. A confirmed exclusion rules a
  trial out. Affirmed inclusions and false exclusions establish eligibility. Missing or
  conflicting evidence and an unmet inclusion stay in needs checking. The exclusion guard
  applies to rules about a condition other than the study condition. Historical diagnoses
  without a resolution cue satisfy an unqualified condition. Explicit recency still needs a
  dated fact. Qualifier evidence must be grounded in the fact span.

- 2026-12-11 — The reader reports strict and lenient scores side by side. The secondary
  lenient metric matches identical descriptors or descriptors separated by exactly one
  direct `BROADER` edge in either direction. Each expected and predicted item may be used
  once per topic, with maximum-cardinality matching. The gate uses strict precision and
  recall, both at 85%. The spent test cohort becomes development split `dev2`.
- 2026-12-11 — MeSH class edges carry their source (`PA` or `tree`). Supplementary indexing
  cross-references alone do not create class edges. Supplementary vocabulary comes from unambiguous
  eligibility matches across the public April 2021 registry snapshot and named components of
  supported clinical compounds. Dictionary-noise frequencies come from 2021 judged trials.
- 2026-12-11 — Keep the downloaded datasets and their manifest local. Count holdout topics from qrels
  until the freeze permits reading their descriptions. Demo export defaults to the development split.
- 2026-12-11 — Use Node 22 and TypeScript 6, within the supported `typescript-eslint` peer range.
  CI runs the current quality gates on Linux, macOS and Windows.
- 2026-12-10 — Name: Ariadne ("the thread through the trial labyrinth").
- 2026-12-10 — Evaluation re-ranks the trials NIST judged for each patient; tuning on 2021 only;
  2022 run once after a hash freeze.
- 2026-12-10 — Models compile rules offline only; the app and the benchmark decide with the graph.
- 2026-12-10 — UI design: `DESIGN.md` at the repo root, adapted from VoltAgent's design analysis (MIT).
  Green means eligible and nothing else; primary buttons are white; fonts self-hosted.

## Known issues and open questions

- Both live provider benchmarks remain unmeasured. A hosting provider that
  cannot honor the registered model ID, zero temperature or the tool protocol
  cannot produce a comparable run. The Ollama tag alone does not verify weights.
- WP2's first independent atom score uses `labels/parser-reference-2021.json`.
  Overlap improves concept matching. Exact anchoring and numeric leaf recall remain weak.
- Clinical modifiers absent from the supported grammar can still be lost. The
  release regressions cover laterality, invasiveness, selected biomarkers,
  stage and functional class; they do not measure comprehensive qualifier recall.
  The refreshed snapshot spot check contains compound exception prose and a
  heading mistaken for a criterion. The snapshot remains an engine diagnostic.
- WP4 strict recall remains below 80% on dev2. Section handling is tested on synthetic notes
  with headings. TREC gate data has no section-heading evidence to credit.
- The owner authorized the WP6 2021 development run. The freeze and 2022 run still require approval.
- The Chia model arm remains unmeasured. The model-assisted rules increased Excluded@10
  in the separate paired 2021 registry comparison.
- The GitHub Actions matrix is configured. The first hosted run remains pending.
- Chia's figshare license metadata is blank. The original archives are available locally for WP3.
  Confirm redistribution terms before including either archive in release assets.
- NVL licence not yet checked (feature 2 falls back to SVG if it does not fit).
- Verified installed `relate pull` and `relate push` flags. Live Aura counts await the owner's instance.

## Session log

### 2026-12-12 — claude-auditor — Judges' command-line guide and interactive ask

- JUDGE.md has a step-by-step command-line guide: clone, `npm ci`, `npm run judge`, `npm run demo` with what to click, asking questions in the app or the terminal, then `npm run check` and `npm run results:check`. Checked on a fresh clone from GitHub: `npm ci` and `npm run judge` passed in 55 s and the demo server answered.
- `npm run ask -- --allow-remote` with no question opens an `Ask Ariadne >` prompt for several questions. Up to eight tool rounds; when they run out or the model replies empty, a last round offers no tools and asks for an answer from the results so far (unit tested). The answer budget is 4,000 tokens. Three sample questions answered live through OpenRouter.

### 2026-12-12 — claude-auditor — Wide layout, decision graph, Rehearse and Ask

- At 1100 px and wider the Patient screen shows the trial list beside a workspace with Note, Why and Rehearse tabs; below that Trials is a tab. From 1280 px the rail shows labels. Scrollbars are hidden everywhere.
- The Why tab opens with a decision graph: each rule runs from the note’s fact through its MeSH path to the rule and then the verdict (shown from 900 px; narrower screens keep the per-rule graph path). Each rule carries a mark and a word.
- Rehearse adds one “has” or “denies” fact to the note, rechecks the trials in the worker, shows which verdicts change and why, and leaves the note and the engine’s current patient as they were. Ask Ariadne answers four kinds of question from the verdicts on screen (`src/web/insight.ts`, unit-tested); no model is used.

### 2026-12-12 — claude-auditor — App shell and landing page after the DeferGraph layout

- Layout decision (DESIGN.md colours, type and no-shadow rules unchanged): a left icon rail replaces the top navigation, a top bar carries the page label and the request counter, and every screen has a title with a one-line lede. Home is the new default screen: a hero with a static synthetic example of one verdict thread, a five-step judge’s walkthrough and a Relate section with the run commands. It states no benchmark numbers. Segmented tabs now work the same way on Patient (Note, Trials, Why), Trial team (Costly rules, Clinic board, Peers) and Evidence (Benchmark, Locked out, What’s new); a re-render keeps the open tab. The browser tests open `/#patient` and click the tabs.

### 2026-12-12 — claude-auditor — Tabs for the patient flow, styled controls, open decision graph

- The Patient screen is now three tabs: Note, Trials (with a count) and Why. A sample or Find trials opens Trials, and opening a trial opens Why. The page starts on Trials. The decisive exclusion’s graph path opens by default. Controls (buttons, toggles, slider, accordions, select, date, file input) use the design tokens only. The fixture and registry browser tests click the tabs where they touch hidden panels.
- OpenRouter reasoning is switched off for benchmark requests, and the OpenRouter model is registered in `config/agent-2021.json`. The live claims run completed with 1 of 50 answers truncated. The agent run was still pending when this was written.

### 2026-12-12 — claude-auditor — Simplify the patient screen and qualify the gate on Evidence

- Evidence no longer says Gate B passed without qualification. It states that the gate was met on point estimates only when the paired p-values are not both below 0.05, and prints them. The Patient screen shows a one-line count of eligible, needs-checking and ruled-out trials under the results heading, and the facts read from the note are compact chips. Bundles rebuilt.
- Node 24 check reported 444 passed, 1 skipped. Statements 97.17%, branches 93.16%, functions 97.32%, lines 98.99%. Playwright fixture suite reported 2 passed.

### 2026-12-12 — claude-auditor — Register OpenRouter for the live benchmarks

- `config/agent-2021.json` now registers `openai-compatible` with `deepseek/deepseek-v4.1-flash-1017`. The live commands refuse any other provider or model. The clean replay supplies the OpenRouter base URL and a 0.002 USD per-attempt ceiling for its dry runs, and the two dry-run reports were regenerated. The mock reports did not change.
- Node 24 check reported 442 passed, 1 skipped. Statements 97.17%, branches 93.16%, functions 97.32%, lines 98.99%. No live model call ran. The owner runs `claims` and then `agent` in a private terminal.

### 2026-12-11 — codex-lead — Verify release evidence in a clean Windows checkout

- Unbundled `1ad780c` into an independent checkout with no remote, then ran
  the locked offline install and checks on Node 22.24.0. With real MeSH,
  `npm run check` reported 440 passed, 0 skipped. Statements 97.24%,
  branches 93.23%, functions 97.32%, lines 98.99%.
- `npm run results:check` reproduced the deterministic 2021 reports,
  trial-team and snapshot diagnostics, submission scoreboards, dependency
  license copies and browser bundles. The verification checkout stayed clean.
- The browser replay and mutation summaries are linked below. The historical
  compiler comparison and spent reader report are preserved. No model,
  2022 or reader gate was run. Live provider and Aura checks, independent
  clinical acceptance, recording and publication remain open.

### 2026-12-11 — codex-lead — Regenerate 2021 development evidence

- The deterministic replay regenerates the compiler, parser, development
  reader, Chia, NIST, snapshot and trial-team evidence. The current ranking
  clears numerical Gate B. Preserve the prior Gate B failure, the failed spent
  reader result and the historical cache-only compiler comparison.
- The complete Stryker gate and the four targeted audit mutations ran. The
  compiler-specific subdivision exposed narrow tests around unknown scope,
  negation, exceptions and nested windows. Added validator checks before the
  final mutation replay. The full run passed at 83.38%. The incremental replay
  after the final changes scored 85.00% overall, 81.86% for the compiler and
  86.10% for the evaluator. The final report records the runtime-error mutants.
  [Generated mutation report](../results/mutation.json)
- Node 22 with real MeSH reported 440 passed, 0 skipped. Statements 97.24%,
  branches 93.23%, functions 97.32%, lines 98.99%.
- Playwright reported 5 passed, 0 skipped across fixture and historical modes.
  The historical suite verifies the source-checked route, the claims scene,
  and Node/WASM parity for every shipped case. Its cold-run report records
  both first-card timings, one-page print and the all-screen axe results.
  [Generated browser evidence](../results/registry-demo-2021.json)
- The release payload includes upstream binary notices and pinned OCR native
  dependency license texts. Emscripten object-level runtime inventory and the
  live Aura round-trip remain unverified.
- Next: verify the deterministic evidence from a clean checkout of this
  release-evidence commit.

### 2026-12-11 — codex-lead — Close scope gaps found in the public snapshot spot check

- Generic metastatic disease cannot satisfy a site-qualified exclusion.
  Treatment lists with a shared indication, external medication references,
  procedure candidacy, symptomatic disease and exclusive scope that the parser
  cannot represent stay unknown. Slash-delimited classes retain every
  supported alternative. Tests use synthetic phrases.
- The four audit mutations independently failed their targeted tests in a
  disposable checkout. The historical browser probe passed at both viewports.
- Node 22 with real MeSH reported 437 passed, 0 skipped. Statements 96.97%,
  branches 92.23%, functions 97.32%, lines 98.82%. The development report and
  browser replay are regenerating from the revised rules.

### 2026-12-11 — codex-lead — Verify route alternatives and scope Aura changes

- Route search now evaluates alternative leaves from the stored rule while
  keeping the displayed proof independent. It caps hypothetical evaluations,
  preserves documented facts and verifies the complete trial in a rolled-back
  transaction. An age-or-procedure fixture proves the alternative is reachable.
- Aura checks trial metadata and criterion IDs, owners, kinds and wording
  against the remote source before and after the pull. The local diff requires
  two named captures of the same MeSH condition. Private relationships fail
  the registry boundary test. A live round-trip still requires the owner.
- The fixture Pages build includes the Apache license, upstream browser bundle
  notices, Zod license and font OFLs. Naptha documents the bundled English OCR
  data as its integerized Tessdata Best model.
- Node 22 with real MeSH reported 431 passed, 0 skipped. Statements 96.96%,
  branches 92.21%, functions 97.31%, lines 98.82%. Next: clean results replay
  and cold browser verification.

### 2026-12-11 — codex-lead — Restore replay inputs and strengthen MCP safeguards

- Result replay regenerates the locked-out diagnostic and registry trial-team
  report before building the browser. The spent reader report is copied solely
  as historical evidence.
- MCP rejects oversized notes and unexpected keys without echoing their
  contents, names unknown public identifiers with safe error codes, and
  documents the synthetic-only boundary for hosted assistants.
- Regression tests cover refusing an unverified route, the exact registered
  topic list, the MCP size ceiling and decisive registry demographics.
  The complete Stryker run is in progress.
- Node 22 with real MeSH reported 429 passed, 0 skipped. Statements 97.08%,
  branches 91.91%, functions 97.63%, lines 98.81%. Next: route alternatives
  and same-scope Aura comparisons.

### 2026-12-11 — codex-lead — Complete the provider protocol audit fixes

- The Anthropic follow-up keeps the tool schema and disables another call. The
  local mock rejects tool history without that schema. Both harnesses separate
  truncated responses from other invalid answers without retaining provider text.
- OpenAI-compatible response aliases require an exact, registered list. The
  default model identity, consent, data boundary and budget reservation are unchanged.
- Node 22 with real MeSH reported 428 passed, 0 skipped. Statements 96.88%,
  branches 91.41%, functions 97.29%, lines 98.56%. The provider mutation report
  records all 60 targeted mutants killed. No live models were called.
- Next: clean replay, MCP safeguards and full mutation gate.

### 2026-12-11 — codex-lead — Make registry demographics and claim polarity explicit

- A missing restricted age or sex stays unknown across the matcher, clinic,
  routes, MCP and NIST ranking. A documented conflict retains its bound and
  blocks both the original verdict and hypothetical route. Unrestricted
  metadata adds no requirement.
- Claim checking distinguishes negated and tentative statements, compares
  independently scoped assertions, and counts malformed trial references as
  unverifiable. Browser, clinic and MCP expose decisive demographic evidence.
- Node 22 with real MeSH reported 425 passed, 0 skipped. Statements 96.88%,
  branches 91.41%, functions 97.29%, lines 98.56%. The regenerated 2021
  reports are pending. Next: fix hosted benchmark completion handling.

### 2026-12-11 — codex-lead — Preserve source scope in eligibility rules

- Preserved supported biomarker, class and site restrictions on their diagnosis.
  Combined source requirements that cannot be mapped to the available facts
  now need review. Model validation rejects omitted leaves, qualifier loss and
  Boolean scope changes. Existing numeric grounding checks remain active.
- The old reproductive criterion no longer supplies the historical route.
  The replacement is NCT01619514's single breast-cancer inclusion and registry
  sex requirement, demonstrated with a labelled synthetic case. Added a
  registry test for the complete criterion, competing evidence and rollback.
- The cached compiler-v2 comparison remains a historical result. Next: apply
  three-valued registry demographics and carry decisive evidence into claims.
- Node 22 with real MeSH reported 418 passed, 0 skipped. Statements 96.9%,
  branches 91.25%, functions 97.56%, lines 98.54%.

### 2026-12-11 — codex-lead — Share providers across the chatbot and paired agent benchmarks

- Replaced the loopback-only call site in WP8 and WP14 with Ollama, Chat
  Completions and Anthropic Messages adapters. Kept the sampling and scoring
  protocols and normalized tool-call correlation. Both paired arms use one
  final-response contract. Reused the compiler's HTTP transport, retries,
  budget reservations and usage journal.
- Before a hosted call, the benchmark checks explicit opt-in, the registered
  public inputs and the provider/model registration. It records only public IDs,
  categories and usage. Updated agent, claims and MCP setup, README, release
  disclosures and the code map.
- Node 22 with real MeSH reported 411 passed, 0 skipped. Statements 97.01%,
  branches 91.95%, functions 97.1%, lines 98.58%. Targeted Stryker detected all
  60 refusal and cap mutants. Both offline dry runs and fixture mocks generated
  reports. An isolated no-key dry run confirmed that changing either the model
  or provider changed registration while preserving the paired sample.
  [Mutation result](../results/agent-provider-mutation.json)
- Next: the owner selects and commits a pinned API model and runs the chosen
  benchmark after reviewing its offline estimate. No real model calls or
  holdout runs occurred during implementation.

### 2026-12-11 — codex-lead — Finish the local demo and submission pass

- Fixed horizontal overflow from long registry titles, replaced stacks of
  narrower-rule buttons with a labeled selector, and tightened the plain-language
  path explanation. The final desktop and phone audit checked all screens,
  no serious or critical findings, and a one-page A4 shortlist.
- README, Devpost, publication steps and the under-two-minute recording script
  describe the verified historical mode and the public fixture mode. All clinical
  demonstration cases are labeled synthetic. The release remains local.
- The historical video guide was rehearsed through its exact clicks. Node 22
  reported 402 passed, 1 skipped. Statements 96.94%, branches 91.87%, functions
  97.1%, lines 98.58%. Playwright reported 3 passed, 0 skipped across both modes.
  A fresh Windows archive reported 402 passed, 1 skipped and matched the browser bundles.
- Live measurements still require the owner to run the two loopback model
  harnesses and verify their Aura instance. No held-out benchmark ran.

### 2026-12-11 — codex-lead — Exercise the chatbot benchmark with planted answers

- The fixture mock sent eligible, ineligible, invented-trial, and invented-fact
  examples through the same local MCP checker. The generated report stores
  categories and public identifiers only. Added the mock and agent registration
  artifacts to deterministic replay.
- The owner-run command uses the shared loopback model on fixed 2021 development
  pairs. No live model ran. Next is final viewport testing and submission copy.

### 2026-12-11 — codex-lead — Show historical scope and local Aura changes

- Scanned the entire compact registry and applied the deterministic evaluator
  to the registered breast-neoplasm slice and in-scope 2021 development notes.
  The compiled fingerprint and report reproduced byte-for-byte. Spot-checked the
  generated public criteria and documented dropped qualifications as a limitation.
- Evidence reads the generated scope and counts. The Aura diff enriches the
  ignored local seed, shows additions and changed records, and distinguishes
  records outside the pull. Live Aura verification awaits the owner's instance.
- The fixture browser flow passed and verified the generated snapshot total and
  the Aura section. Next is the chatbot benchmark harness.

### 2026-12-11 — codex-lead — Rank trial costs and compare the historical peers

- Ordered costs by sole blockers, then matching exclusions. The clinic board shows
  the same synthetic case outcomes when a team tries a narrower rule. The peer
  view shows shared intervention classes and actual rule-atom differences.
- The local registry browser test opened a real reciprocal breast-cancer peer.
  Fixture tests verified a change in clinic outcomes and no readmission of cases
  matching the narrower exclusion. Next is the full-snapshot 2021 analysis.

### 2026-12-11 — codex-lead — Add patient review controls

- Added plain-language and clinical views, a screening date slider, and a
  one-page print shortlist that omits notes. The slider keeps relative evidence
  anchored to the note date. The browser test watches a real window expire.
- The claim checker restores the active Patient evidence after a separate check.
  Complex optional route searches run on request so they cannot block browsing
  and initial calendar adjustments.
- Playwright reported 3 passed, 0 skipped across both demo modes. Next is the
  trial-team clinic board and peer surface.

### 2026-12-11 — codex-lead — Register the paired local-agent comparison

- Fixed balanced 2021 development pairs, the shared prompt and local model,
  repetitions, and scoring. The dry run writes the registered pairs and hashes.
  Published the owner commands and a synthetic Claude Desktop question in the docs.
- The fixture mock invoked the actual MCP explanation and kept notes out of
  the categorical transcripts. No live model ran. Next is the patient controls.

### 2026-12-11 — codex-lead — Verify the historical demo's signature workflows

- Expanded the historical browser pool with 2021 breast-cancer registry records.
  The export fixes its priority trials, selection bounds and tie order. Labeled
  synthetic cases highlight a real hierarchical cardiac proof and a trial
  opened by one verified hypothetical confirmation.
- The note-to-rule SVG uses the engine's path and respects reduced motion.
  "One fact away" now requires a successful single-step route, rather than
  counting unknown criteria. Desktop and phone measurements are in
  `results/registry-demo-2021.json`.
- Node 22 check reported 398 passed, 1 skipped. Statements 96.94%, branches
  91.86%, functions 97.08%, lines 98.58%. Playwright reported 3 passed,
  0 skipped across the fixture and historical modes. Next is the local
  2021 agent comparison harness.

### 2026-12-11 — codex-lead — Score the completed compiler cohort

- Replayed the registered cache through the current validator and ranked both
  arms on the same 2021 candidates and feature weights. The model arm improved
  NDCG@10 and increased Excluded@10. The paired report records the fallback
  reasons and billed usage. Keep deterministic rules in the app.
- Regenerated README and Devpost from the paired report. Regenerated compiler
  diagnostics, Chia development scores and independent parser checks from the
  same qualifier fix. Node 22 check reported 398 passed, 1 skipped. Statements
  96.94%, branches 91.86%, functions 97.08%, lines 98.58%.

### 2026-12-11 — codex-lead — Demonstrate measured exclusion costs and rerun 2021

- Fixture Trial team uses a dedicated synthetic cohort, with an actual increase
  in known eligible cases when the cardiovascular exclusion is narrowed. The
  historical trial shows a matching exclusion separately from sole blockers.
- Re-ran the full 2021 judged-pool benchmark. Gate B failed. The paired
  results and error analysis are under `results/`; no held-out data was run.
- Node 22 check reported 398 passed, 1 skipped. Statements 96.94%, branches
  91.86%, functions 97.08%, lines 98.58%. Offline Playwright reported 2 passed,
  0 skipped. Next is the completed cohort cache.

### 2026-12-11 — codex-lead — Require evidence for narrower exclusions

- Keep laterality, invasiveness, biomarker status, tumour stage and functional
  class on the concept they restrict. Clinical alternatives keep their ordinal
  scope. Explicitly negated qualifiers do not establish the restriction.
- Revalidate cached model leaves against qualifier evidence and fall back when
  a leaf drops a restriction. Cache identities and the registered prompt remain intact.
- Node 22 check reported 398 passed, 1 skipped. Statements 96.94%, branches
  91.86%, functions 97.08%, lines 98.58%. The 2021 rerun started.

### 2026-12-11 — codex-lead — Claim final development

- Owner confirmed the compiler cohort run finished. Fix the release audit gaps
  and regenerate the 2021 baseline, then score the fixed cohort from cache.
- Continue with the local registry demo, the agent harness and remaining app
  features in owner order. Publishing and recording wait for development.

### 2026-12-11 — codex-lead — Reproduce development evidence and record a compiler limit

- The scratch 2021 replay matched the deterministic reports. Its web comparison
  flagged the three fixture assets that changed during the proof-ordering fix.
  The 2022 benchmark and the sealed reader gate remain untouched.
- The historical registry demo passed eight desktop and phone axe scans with no
  serious or critical findings. The verdict spot check found a dropped qualifier
  in a deterministic exclusion, now documented in Evaluation and Devpost.
- A second clean Windows archive hit the default test timeout opening and
  reopening the native fixture database. The isolated rerun passed in that
  archive. Set a bounded timeout on the file round trip alone for cold installs.
  A separate clean archive build matched the final fixture web assets.
- Next: owner confirms cohort completion, then run the read-only cache scorer.

### 2026-12-11 — codex-lead — Show the decisive trial proof first

- Rebuilt the historical demo and inspected the ruled-out flow on desktop and
  phone. The card identified a matching exclusion, while the proof drawer could
  put unresolved criteria first. The drawer now places proven exclusions at the
  top and labels them. The Playwright flow checks the named exclusion in both places.
- The local trial-team CLI ran on the 2021 development cohort. The full cohort,
  clinic board, hosted OS matrix and live Aura transfer remain open.
- Node 22 check reported 393 passed, 1 skipped. Statements 96.8%, branches
  91.84%, functions 96.56%, lines 98.55%. Playwright reported 2 passed, 0 skipped.

### 2026-12-11 — codex-lead — Check Aura slice completeness

- Check the requested condition against the local Relate registry before the
  Aura call. Validate returned trial and criterion counts and IDs against that
  independently selected slice. The fixture test covers direct and inherited
  conditions and an unknown heading.
- The Node 22 check reported 393 passed, 1 skipped. Statements 96.8%, branches
  91.84%, functions 96.56%, lines 98.55%. Live round-trip validation awaits Aura.
- Moved the condition lookup to the native store adapter so adding an Aura-only
  query leaves the reproducible WASM bundle unchanged.

### 2026-12-11 — codex-lead — Local release bundle and submission verification

- `npm run release` builds a singular Relate fixture database, inventory, SHA-256 checksums
  and CycloneDX SBOM. The release and Aura seed share a registry-only writer.
- Published-source instructions, evaluation and privacy docs, change log and ADRs
  are in the repository. README and Devpost will display the paired compiler cohort
  when the cache scorer generates its report. The demo still uses deterministic rules.
- Rehearsed the recording on a local GitHub Pages-style project path in a fresh
  browser context. The cardiovascular graph proof, claim contradiction and
  temporary narrower-rule result appeared at the scripted clicks.
- A clean Windows source archive installed from the npm cache and reported
  393 passed, 1 skipped on Node 22. The hosted Linux and macOS runs are pending.
- Node 22 check reported 393 passed, 1 skipped. Statements 96.8%, branches 91.84%,
  functions 96.56%, lines 98.55%. The native fixture round trip reopens the
  release format read-only. Bundle hashes verified locally.
- Next: owner publishes GitHub Pages and checks the link in an incognito session.
  Wait for owner confirmation of cohort completion before cache-only scoring.

### 2026-12-11 — codex-lead — Read-only MCP tools

- Implemented match, explain, exclusion cost, MeSH path and claim checks on
  the shared local Relate engine. The server emits public rule evidence
  and clears the patient's in-memory state after each tool call.
- The fixture contract test invokes all five tools and verifies unchanged node
  and relationship counts, invalid input handling, rule IDs, and no raw
  fixture note or answer text in responses. See [MCP setup](MCP.md).
- The 2021 local registry smoke reported 10 passed, 0 skipped. It explained eight
  judged pairs and ranked candidates for two topics. All referenced rules existed
  in the registry, and each request left the store counts unchanged.

### 2026-12-11 — codex-lead — Trial-team cohort and peers

- The local trial-team command evaluates the 2021 development cohort. The
  browser uses the synthetic sample cohort. Both share the same exclusion cost
  and narrowing logic and roll back each patient transaction. Narrowing is enabled
  for single positive exclusion atoms with direct MeSH children.
- Peers share a study concept or ancestor and an intervention class. The UI shows
  counts of shared and distinct atoms. Fixture tests cover symmetry, single-rule
  cost, narrowing and rollback. The full 2021–2022 cohort remains unmeasured.

### 2026-12-11 — codex-lead — Aura transfer

- Checked the installed Relate pull and push help. Added dedicated registry-only
  staging, condition-scoped pull and local trial diff. The pulled graph feeds the
  local browser demo. The fixture round-trip verifies patient and fact edges
  are absent from the transfer graph.
- See [Aura setup](AURA.md). Live transfer and remote counts await the owner's
  Aura instance. Next is trial-team cohort logic.

### 2026-12-11 — codex-lead — Submission packet and browser review

- The initial submission packet landed in `c0e5c10`. It includes the Devpost draft,
  recording script, publishing checklist and manual GitHub Pages workflow.
  The owner controls publishing and the live demo URL.
- Opened all four screens at desktop and phone widths. Sample selection now displays
  its source note, the fact list groups identical visible evidence, and the trial-team
  table wraps rules on phones and handles empty comparisons.
- Node 22 recorded 389 passed, 1 skipped, 98.51% line coverage and 91.87% branch coverage.
  Playwright recorded 2 passed, 0 skipped. Next is Aura registry graph transfer.

### 2026-12-11 — codex-lead — Tighten cache-only cohort validation

- A model value atom must quote one comparison. The validator scans the full quote,
  rejects separate thresholds and preserves one explicit range. Added both audit
  cases and positive range coverage. Cached model rules go through current validation.
- Cache-only scoring reads usage without opening a write lock. It refuses scoring
  while the live run holds its lock. The owner continues the live cohort in their
  terminal with the committed prompt.
- Node 22 recorded 389 passed, 1 skipped, 98.51% line coverage and 91.87% branch coverage.

### 2026-12-11 — codex-lead — Settle the revised compiler prompt

- Archived the owner-run [revised pilot](../results/compiler-pilot-2021-90035eaf.json).
  The tested prompt SHA-256 is `90035eaf7f6e77e025cfed62d169509930bf79ce11b01aebb9418418752acd33`.
  Its strict pooled F1 improved on the deterministic baseline through added exact
  concept and value matches. Concept overlap also improved. Duration matches stayed
  at baseline. The pilot measures the frozen development criteria.
- Reviewed all raw rejection records. They cover unsupported numeric units,
  misinterpreted bounds and time windows, and a malformed rule. Local validation
  retained deterministic fallback for those criteria. The prompt stays fixed for
  the registered comparison.
- The remaining work is the owner's capped live run on the registered 2021 cohort,
  followed by cache-only paired scoring. No live cohort requests were made.
- The cache-only pilot replay reproduced the case outputs and scores. Node 22
  recorded 383 passed, 1 skipped, 98.51% line coverage and 91.82% branch coverage.

### 2026-12-11 — codex-lead — Review the protocol 2 pilot

- Preserved the owner-run pilot report byte for byte in
  [the protocol 2 archive](../results/compiler-pilot-2021-protocol2.json). Cache replay
  reproduced the case results, scores, rejections and billed usage without model requests.
  The replay budget field reflected the replay configuration. The archive records the live cap.
- Read the raw value rejections. The accepted model replies supplied no MeSH IDs, and
  the fallback hybrid gained strict F1 through fewer predictions with the same correct
  match count. Concept overlap recall fell. Exact measurement and duration matches
  stayed at the deterministic baseline.
- The revised prompt puts offered concept IDs before the quote, shows grounded numeric
  and temporal leaves, and tells the model to omit placeholder values and windows.
  The dry run verified prompt hash `90035eaf…`. The prompt remains a draft for the next
  owner-run pilot. The cohort has not started.
- Node 22 recorded 383 passed, 1 skipped, 98.51% line coverage and 91.82% branch coverage.

### 2026-12-11 — codex-lead — Local registry demo and cached pilot review

- `npm run demo:registry` generates the local ClinicalTrials.gov snapshot demo from the
  committed trial IDs and synthetic cases. The browser labels the snapshot and status.
  The real seed and offline manifest stay out of Git. See [data terms](../DATA.md).
- Ruled-out cards show the decisive exclusion's ID and text or the registry demographic
  requirement. Added a browser assertion for the exclusion. The registry smoke test checked
  Node and browser order, offline reload and equivalent sample verdicts with the full MeSH graph.
- README and Devpost credit Claude's original implementation. Their generated score
  discussion records the paired Excluded@10 result and comparison with exact matching.
- Grounding distinguishes negated inequalities and rejects empty model time windows.
  A complete pilot can be revalidated from its cache with `--pilot --score`.
- Node 22 recorded 383 passed, 1 skipped, 98.51% line coverage and 91.82% branch
  coverage. With real MeSH it recorded 384 passed, 0 skipped, 98.51% line coverage
  and 91.9% branch coverage. Browser checks recorded 2 passed, 0 skipped.
- `npm run results:check` reproduced the deterministic reports and browser bundles.
  The incremental Stryker replay passed and recorded runtime errors separately.
- Next: review protocol 2 pilot scores and raw rejections before editing the prompt.
  The 2021 cohort has not started.

### 2026-12-11 — codex-lead — Ground model output and prepare the rerun

- Model values and time windows use literal numeric, operator and unit evidence.
  Concept IDs must exist in MeSH and be offered for the rule. Candidate hints now
  include the existing clinical abbreviation vocabulary.
- The pilot keeps raw rejected answers and their reasons in an ignored data directory.
  The model transport retries timeout and transient HTTP responses with a separate budget
  reservation for each attempt. Live runs require an explicit cumulative cost cap.
- Dry runs use public metadata for price estimates and report the concurrency and
  timing assumptions. The cohort checks that a matching pilot improves exact-span
  micro-F1 pooled across concept, value and window fields.
- Node 22 recorded 377 passed, 1 skipped, 98.49% line coverage and 91.74% branch coverage.
  The pilot dry run used public endpoint metadata. The owner runs the credentialed pilot.

### 2026-12-11 — codex-lead — Rebuilt the 2021 evidence and checked the pilot identity

- Rebuilt the deterministic compiler, reader, ranker and generated demo artifacts
  after the audit fixes. The default compiler report now records provenance for
  the selected compiler and includes a model prompt hash only for model cache replay.
- Chia development diagnostics separate missing vocabulary, dropped or misanchored
  relations and ambiguous aliases. Compared the development changes with the archived
  baseline. Scored the independently registered held-out trial split once and saved
  its generated report with the local seal outside Git.
- Fixed the prior Excluded@10 test claim and covered the direction with asymmetric
  fixtures. The evidence check and browser tests used synthetic patient input.
- Node 22 recorded 350 passed, 1 skipped, 98.62% lines and 91.57% branches.
  With real MeSH it recorded 351 passed, 0 skipped, 98.62% lines and 91.66% branches.
  Browser checks recorded 2 passed, 0 skipped. The full Stryker run cleared the
  aggregate, compiler and evaluator thresholds.
- `npm run results:check` reproduced the 2021 deterministic reports and browser
  bundles in an independent scratch checkout.
- The latest available live pilot report used the second prompt (`74a8c816…`). Its
  model-plus-fallback scores tied the deterministic baseline. The revised prompt
  (`ab8b2359…`) remains a draft while the owner runs the pilot for that identity.
  The registered 30-topic run has not started.
- See the refreshed [2021 result](../results/2021.md), [reader development result](../results/reader-dev2-2021.json)
  and [audit notes](review/audit-follow-up.md). Both gates remain failed.

### 2026-12-11 — codex-lead — Audit replay and pilot tuning in progress

- Archived the original parser report before regeneration. Added historical completion
  and ongoing treatment probes, expanded lab reads and target suppression, and made the
  rank and margin tests asymmetric at the audited boundaries. Expanded the mutation scope.
- The first DeepInfra pilot exhausted the output cap in reasoning. The second improved
  validation coverage but its score matched v1. The third uses the provider's explicit
  non-reasoning setting and an example with absent optional fields. The owner runs it.
- The fixture demo reproduced after a fresh archive and `npm ci` on Node 22. Both
  Playwright tests passed, including offline OCR.
- Open: `npm run results:refresh` is rebuilding the deterministic artifacts in order.
  Review the next pilot before fixing the final prompt. Chia held-out scoring has not run.

### 2026-12-11 — codex-lead — Local fixture demo

- Built the route planner and graph-backed claim checker. The demo runs Relate WASM
  in a dedicated worker and uses synthetic source files to generate its seed.
- The Patient, Check an AI, Trial team and Evidence screens use the local graph.
  Trial comparison uses the fixture cohort. The release cohort and intervention-class
  peer metric belong to WP9. README and Devpost scores come from generated results.
- The Node 22 check recorded 256 passed, 1 skipped, 98.38% lines and 90.82% branches.
  Both Playwright checks passed, including offline matching, online ranking equality
  with Node, assertion of no planted note persistence and English OCR while offline.
- Next: complete the remaining WP4–WP6 audit fixes. In parallel, the owner reruns
  the pilot after the prompt and reasoning-budget revision.

### 2026-12-11 — codex-lead — OpenRouter pilot and audit follow-up

- Fixed unread numeric limits in the evaluator and validator. The original regression
  table runs through the reader, compiler and evaluator for both rule kinds.
- Standardized prompt line endings and registered the fixed 2021 topic set and BM25
  candidate depth. Added the pilot, cache replay, usage journal and paired comparator.
  Duplicate verbatim criteria in the parser references use the first registry occurrence,
  matching the existing scorer. Chia model runs use a trial-level development partition.
- Node 22 recorded 252 passed, 1 skipped with 98.87% lines and 93.51% branches.
  The pilot dry run found 50 distinct criteria without network access. The live pilot
  runs in the owner's terminal. No model result is available yet.
- Next: implement the fixture demo while the pilot runs. Review the generated pilot
  scores and reasons before committing the settled prompt or starting the cohort.

### 2026-12-11 — codex-lead — WP4–WP6 audit remediation

- Tracked the independent audit files in `0850936`. In `f5d02ed`, fixed MeSH
  projection for analyte measurements, shared grouped-number parsing, preserved the two
  blood pressure axes, and made dated procedures historical. Moved sex-requirement
  parsing to shared core code and kept malformed sex requirements unknown in evaluation.
- Added inclusive demographic boundary tests. The NIST reporter counts the full error
  population, samples by a committed seed, and shows relevance and excluded results
  alongside paired per-topic outcomes. Mutation scope now includes rank, metrics
  and pure NIST scoring. Aggregate mutation output has one canonical path.
- Clean Node 22 check at `f5d02ed` passed with 229 passed, 1 skipped,
  98.85% lines and 93.2% branches. With real MeSH, 230 passed, 0 skipped,
  98.85% lines and 93.31% branches. Data verification passed.
- Generated reader precision / recall. Dev strict 97.6378% / 87.9433%, lenient 98.4252% / 88.6525%.
  Dev2 strict 84.3137% / 61.8705%, lenient 88.2353% / 64.7482%. The WP4 test path stayed sealed.
- Gate B failed on the regenerated 2021 report. The selected study weight was 0.5.
  Excluded@10 was 3.413333 for full hierarchy versus 3.893333 for BM25 (paired p = 0.090995).
  Full NDCG@10 was 0.539298 versus 0.543927 for exact concept (p = 0.482526).
- `results/mutation.json` records 975 of 1116 detected (87.37%), including 970 killed and 5 detected by timeout.
  Mutation, reader development and 2021 reports reproduced in the clean audit.
  See `docs/review/wp6-remediation.md` for the acceptance map and per-file limits.
- Next: Codex implements the WP3 OpenRouter path. The owner runs live commands
  using a private terminal. WP4 and WP6 remain at their failed gates.

### 2026-12-11 — codex-lead — WP6 2021 development

- Replaced the flat evidence path in the benchmark and browser with compiled verdicts.
  Ranking orders by eligibility state, topical relevance and unknown clause count. Both
  callers use the Relate evidence query. Tests cover the ordered ranking keys and the
  exact, class, time and unknown-handling ablations.
- Gate B failed on 75 topics and 26,162 judged-pool registry trials.
  Full hierarchy lowered excluded@10 from 3.893333 for BM25 to
  3.320000. Full NDCG@10 was 0.538733 versus 0.542419
  for exact concept. See `results/2021.json` and `results/2021.md`.
- The original error report sampled cases by rank. Population cause counts and seeded
  sampling supersede that diagnostic in `results/errors-2021.md`.
- Node 22 clean checkout: 218 passed, 1 skipped, 98.83% line and 93.31% branch coverage.
  With real MeSH: 219 passed, 0 skipped, 98.83% line and 93.42% branch coverage.
  Mutation testing detected 677 of 765 mutants (88.4967%).
- Stopped at Gate B. No freeze or 2022 run. Compiler v2 waits for an API key.

### 2026-12-11 — codex-lead — WP2, WP4, and WP5 audit remediation

- The clean Node 22 bundle checkout passed with 220 passed, 1 skipped, 99.07% line and
  93.26% branch coverage. With real MeSH enabled it recorded 221 passed, 0 skipped,
  99.07% line and 93.37% branch coverage. Six targeted spot mutations were caught.
- `results/mutation-wp5.json` records 664 of 748 mutants detected (88.7701%).
- The first independent parser report is preserved in `results/parser-atoms-2021.json`.
  It reports strict versus overlap concept and numeric scores, with counts only for windows.
- Both development reader reports and the MeSH frequency sensitivity artifact reproduced.
  Dev2 recall remains below the fresh-gate request threshold. No WP4 gate was requested or run.
- See `docs/review/audit-remediation.md` for the acceptance map, results and remaining limitations.

### 2026-12-11 — codex-lead — Audit remediation checkpoint

- Preserved preferred MeSH headings, isolated patient scope predicates, validated single-sex model
  atoms, tested numeric comparison boundaries, and recorded the first independent parser score.
- The first clean bundle checkout exposed a Windows line-ending mismatch in the schema test.
  The comparison now normalizes carriage returns. Numeric grammar probes also found a platelet
  unit normalization defect for superscript 3. That correction followed the first parser run and
  came from synthetic mutation tests. The first parser report remains unchanged.
- A clean checkout also exposed a CRLF-sensitive shebang match in the code-map generator.
  Source line endings are normalized before extracting module descriptions.
- The expanded mutation run detected 664 of 748 mutants (88.7701%). See
  `results/mutation-wp5.json`. Linux CI now runs the mutation gate.
- The clean audit replay and expanded mutation run are in progress. WP6 remains unstarted.

### 2026-12-11 04:06 IST — codex-lead — WP5

- Changed: Added migration 002 and the compiled expression and atom loader. Relate supplies
  candidate facts via direct MeSH hierarchy paths and pharmacologic-class edges. Pure evaluation
  applies Strong Kleene logic, explicit unit conversions, calendar windows and grounded
  qualifier evidence. Evidence about the trial's studied condition is excluded from rules
  explicitly about another condition.
- Performance: Replaced repeated graph traversal with trial-owned rule lookups and a prepared
  pool with patient-side evidence retrieval. On the largest 2021 registry pool, the hand-built
  fixture patient used 616 trials and 10,887 compiled criteria. The slowest of
  5 patient evaluations took 76.968 ms against a 1,000 ms budget. One-time rule
  pool preparation took 6,467.740 ms. Loading the graph took 10,060.899 ms. Source:
  `results/evaluator-evidence-2021.json`.
- Node 22 default check: 124 passed, 1 skipped. Core line coverage 98.81%, branch coverage
  91.97%. Tests cover all Kleene inputs, unrelated facts, the two-year infarction
  exception, explicit units, hierarchy and class paths, transactional concept changes,
  prepared-pool reuse and unchanged graph counts after rollback.
- Next: Stop at WP6 for owner approval. WP4 remains gate failed pending the fresh gate
  and WP2 still awaits independent atom labels.

### 2026-12-11 03:51 IST — codex-lead — WP4 remediation

- Changed: Separated the two development reports from the fresh named gate, preserved label
  bytes, and left the historical test report and seals intact. The strict and one-edge
  lenient scores use the same denominators. Added coverage for susceptibility, future
  therapy, contracted list negation, analytes, dated procedure sections and explicit
  MeSH descriptors with source acronyms. Rebuilt the browser bundle.
- Registry: Generated the single-word collision stoplist from 375,580 unlabelled eligibility
  records. The reader preserves protected clinical terms and multiword contexts.
- Node 22 default check: 107 passed, 1 skipped. Core line coverage 98.68%, branch coverage
  90.61%. The skip is the optional full-MeSH fixture.
- Development precision/recall from `results/reader-dev-2021.json`: strict
  97.6378% / 87.9433%, lenient 98.4252% / 88.6525%.
- Spent cohort precision/recall from `results/reader-dev2-2021.json`: strict 84.3137% /
  61.8705%, lenient 88.2353% / 64.7482%.
- Open: WP4 remains gate failed. Fresh labels have not been opened. WP2 atom labels remain
  pending. Next: WP5 against hand-built patient graphs.

### 2026-12-11 — codex-lead — WP4 remediation claim

- Claude's clean-clone reproduction of `e4da66d` found 100 passed, 1 skipped, 98.70% line
  coverage and 91.46% branch coverage. The earlier check explicitly enabled the local
  real-MeSH test. Future reports give both run counts and the exact coverage for the named run.
- Preregistered the secondary score before implementation. Next: scope and vocabulary
  remediation followed by the two development reports. The fresh gate awaits Claude.

### 2026-12-11 03:28 IST — codex-lead — WP1–WP4 review

- Changed: Implemented independent leaf scoring for the compiler, reused the shared MeSH
  vocabulary for inflections, protected conjunctions inside clinical terms, and expanded
  measurement and unit parsing. Made missing supplementary MeSH data a hard error and
  selected supplementary vocabulary across the public registry snapshot.
- Reader: Migrated the benchmark and browser to `readPatientGraph`. Added scoped assertion and
  negation handling, filtered standalone anatomy, tests and analytes, kept dated chronic disease
  affirmed, and expanded clinical shorthand and compound phrases. The split runner pins label and
  input hashes and reserves the one-time gate. Regenerated the browser bundle and code map.
- Tests: `npm run check` on Node 22 with `ARIADNE_REAL_MESH=1` passed 101 tests. Core coverage:
  98.70% lines and 91.61% branches. The duplicate scan found zero clones. The generated MeSH
  audit covered 375,580 snapshot trials. Dictionary build took 2.14 seconds.
- WP4 evidence: `results/reader-dev-2021.json` reported 95.5% precision and 90.1% recall
  on 15 development topics. The one-time frozen test on 15 separate topics reported
  77.1% precision and 65.5% recall against 85.0% required for each. See
  `results/reader-2021.json`. Both splits use AI-drafted reference labels, not clinician-reviewed.
- WP2 evidence: `results/chia.json` reports entity F1 0.261, relation F1 0.066 and
  7.04% exact projected-tree match across all criteria. Independent registry atom labels remain pending.
- Next: Owner decision on the failed WP4 gate and independent WP2 labels. WP5 has not started.

### 2026-12-11 — codex-lead — WP1–WP4 review checkpoint

- Committed parser label provenance and atom scoring, shared inflections, the timeline reader migration,
  the reader split seal, Boolean phrase protection, a snapshot-wide supplementary audit, loud missing-file
  handling and expanded measurement parsing. The focused measurement and timeline suite passed 52 tests.
- Next: chronic and assertion scope fixes, development scoring, then the coverage gate and the one-time
  reader test. Independent parser reference labels are pending. WP5 has not started.

<!-- Newest first. Template:
### YYYY-MM-DD HH:MM IST — <session name> — WP<n>
- Changed: …
- Files: …
- Tests: … (counts, commands)
- Decisions: …
- Open: …
- Next: …
-->

### 2026-12-11 02:23 IST — codex-lead — WP4
- Changed: Reused the existing phrase and abbreviation reader for all five certainty states,
  calendar-aware dates, decimal measurements, and optional drug-class projection. Fixed age
  reading to respect infant age units and fixed sentence segmentation around decimal points.
- Files: `src/core/patient.ts`, `src/core/text.ts`, `src/core/temporal.ts`,
  `src/core/compiler/patterns.ts`, `src/bench/reader.ts`, `src/cli/check-reader.ts`,
  `tests/unit/patient-timeline.test.ts` and `DATA.md`.
- Tests: `npm run check` with `ARIADNE_REAL_MESH=1` passed all 62 tests. The reader benchmark
  generated 15 topic IDs and rejected the incomplete template before reading topic descriptions
  or writing a score. A synthetic fixture verifies the scorer emits only aggregate metrics.
- Decisions: Dates resolve against the explicit reference date. Year-only phrases use January 1.
  The asserted-concept metric counts affirmed current and past mentions once per concept. The
  reader leaves drug-class expansion off by default so the evaluator can prove it with graph edges.
- Open at session end: the original label template had not been filled. The review supersedes it
  with separate AI-drafted development and test reference sets. Clinical review remains outstanding.
- Next at session end: validate the local reader before advancing to WP5.

### 2026-12-11 02:17 IST — codex-lead — WP3
- Changed: Added source validation, canonical unit handling, a content-addressed cache with atomic
  writes, the offline compile command, and projected entity, relation and tree scoring for Chia.
  Moved the existing ZIP reader to `tools/zip.mjs` for both fetch and benchmark callers.
- Files: `src/core/compiler/validator.ts`, `src/core/units.ts`, `src/bench/compile-cache.ts`,
  `src/bench/chia.ts`, `src/cli/compile.ts`, `src/cli/chia.ts`, `prompts/compile.v1.md`,
  `results/compile-report.json`, `results/chia.json` and `tests/unit/offline-compiler.test.ts`.
- Tests: `npm run check` with `ARIADNE_REAL_MESH=1` passed all 45 tests. The cache tests validated
  replay, prompt/model partitioning and corrupt-entry fallback. Two deterministic compile runs
  wrote 402,034 rules and matched by SHA-256.
- Chia: 12,409 source criteria in the Without Scope archive, 3 invalid annotations dropped. V1
  entity F1 was 0.261, relation F1 was 0.066, and 874 of 5,973 comparable projected trees matched.
  These are projected scores for supported annotation kinds and relationships.
- Open: The live model path and Chia v2 run are waiting for an API key. All active compilation
  uses v1. Live execution still needs provider connection, retry/rate handling and cost enforcement.
- Next: WP4 local patient timeline reader and 2021 asserted-concept validation.

### 2026-12-11 02:10 IST — codex-lead — WP2
- Changed: Added versioned contracts, deterministic Boolean compilation, comparison values and
  time windows, and source-span tests. Fixed the existing XML reader to decode legacy carriage
  return references and the splitter to recognize headings at the start of lines.
- Files: `src/core/contracts.ts`, `src/core/compiler/`, `src/core/trials.ts`, `src/cli/check-parser.ts`,
  `tests/unit/compiler.test.ts`, `tests/fixtures/parser-gold-2021.json` and `results/parser-2021.json`.
- Tests: `npm run check` with `ARIADNE_REAL_MESH=1` passed all 38 tests. The property check verified
  source spans across a matrix of Boolean connectors, negations and grouped clauses.
- Data: The historical diagnostic found every criterion and reached 50/50 for copied section kind
  and 46/50 for polarity on agent-written labels. The always-positive polarity baseline was 41/50. The regenerated
  MeSH audit now contains 402,034 criteria and 1,199 supplemental records after decoding line endings.
- Open: The polarity misses involve standalone exceptions, nested relative clauses, inability
  phrasing and a non-borderline qualifier. The 2021 scores measure this development sample.
- Next: WP3 model-independent validator, compile cache and deterministic Chia benchmark.

### 2026-12-11 02:01 IST — codex-lead — WP1
- Changed: Added anatomy and diagnostic branches, read pharmacologic actions and pharmaceutical
  supplementary records from the matching MeSH 2025 files, validated `BROADER` acyclicity, and
  loaded provenance-bearing `IS_A_CLASS` edges in Relate. Reused the exact dictionary for browser export.
- Files: `src/core/mesh.ts`, `src/bench/data.ts`, `src/store/load.ts`, `src/cli/audit-mesh.ts`,
  `tests/unit/mesh.test.ts`, `DATA.md` and `results/mesh-2021.json`.
- Tests: `npm run check` with `ARIADNE_REAL_MESH=1` passed all 19 tests, including the real golden
  phrases, cycle rejection, alias pruning, supplementary lookup, and Relate class provenance.
- Audit: 428,348 criteria from 26,162 2021 judged trials. The report lists 200 terms before pruning,
  with 19 entries suppressed. Build time was 1,879 ms. The derived drug list captures 1,195 SCRs.
- Open: WP4 and WP5 will consume the class edges in patient reading and evaluation.
- Next: WP2 deterministic compiler and 2021 parser validation.

### 2026-12-11 01:01 IST — codex-lead — WP0
- Changed: Reorganized core, store and benchmark modules. Fixed the code-map generator's handling of
  spaces in checkout paths and removed the unused MeSH file loader. Restricted dataset reads to
  the requested split and reused the freeze check for both the benchmark and demo exporter.
- Files: `src/core/`, `src/store/`, `src/bench/`, `src/cli/`, `tools/`, `DATA.md`, `docs/CODEMAP.md`
  and `.github/workflows/check.yml`. Generated `data/MANIFEST.json` locally and downloaded both
  Chia archives with matching publisher checksums.
- Tests: `npm run check` on Windows with Node 22 and 24, 14 tests passing. Regression tests cover
  same-size one-byte corruption, malformed gzip and the holdout guard. ESLint rejected forbidden
  cross-layer imports. `npm run web`, a Relate WASM transaction and rollback smoke test, and
  `npm audit --audit-level=high` passed.
- Data: Node 22 verification matched 15 artifacts and parsed 48,714 of 48,714 judged trials.
  It counted 75 development topics and 50 holdout IDs from judgments. Full verification took
  99.50 seconds. The command output is in local `data/verification.log`.
- Open: Hosted CI and Chia redistribution terms. The rejected MeSH download is excluded from the
  manifest. The 2022 benchmark awaits the freeze and owner approval in WP6.
- Next: WP1 medical knowledge against the verified MeSH descriptor file and 2021 trial criteria.

### 2026-12-10 17:30 IST — Claude (claude.ai) — pre-WP setup
- Changed: readers, MeSH graph, Relate loaders and evidence queries, ranking, NIST scoring with
  freeze lock, browser demo on Relate WASM, data fetcher, rename to Ariadne, AGENTS.md.
- Tests: 10 passing (`npm test`); bench runs end to end on `tests/fixtures/data`.
- Next: owner runs the download; WP0.

### 2026-12-12 · Patient screen as one flow (auditor session)

- The Patient screen is now one structured flow: the note on top (with the recognised facts beside it), then Eligible, Needs checking and Ruled out tabs with a count each, and a detail pane for the trial in focus with Why and Rehearse. Opening a verdict tab puts its best trial in focus; the "Trial in focus" bar always names it.
- Rehearse is a graph of the trial in focus: each fact has an As noted / Has / Denies switch, the rule and verdict nodes redraw, and the trials whose verdict moves are listed below. The rehearsal is not saved and the note is put back afterwards.
- Laptop and desktop widths only; no phone-specific layout work. `e2e/tabs.ts` now has `openTrial` and `cardVerdicts`.

### 2026-12-12 · Compact density and no photo input (auditor session)

- Owner decision: the whole app uses a compact density like the DeferGraph reference (14 px body, 34 px controls, tighter cards, narrower sidebar, wider content). `DESIGN.md` and the Patient body rule in `AGENTS.md` follow it.
- Owner decision: notes are typed or pasted only. The note photo input and the tesseract.js OCR engine, its language data, its licence copies and its two npm packages were removed; `web/licenses/NOTICE.txt` now covers Relate and Zod only.
- Rehearse graph is smaller and the "Trial in focus" bar is gone (the trial name is in the detail pane and the open card is marked in the list).

### 2026-12-12 · Patient screen as three steps (auditor session)

- Owner decision: the Patient screen is a step-by-step flow. Step 1 is the note only. "Find trials" opens step 2, which shows the facts read from the note and the Eligible, Needs checking and Ruled out tabs. Opening a trial opens step 3, the trial's own page with Why and Rehearse. A step indicator (Note › Trials › Why and rehearse) shows where the user is and lets them go back; later steps stay disabled until there is something to show.
- The screening date moved into Rehearse. Facts are no longer shown before the first run.
- The trial list is a table (trial, ID, condition, age, sex, phase, status, why) under each verdict tab. The wording buttons are "Plain words" and "Clinical terms". The note date is a small labelled line next to a right-aligned "Find trials" button.
- The historical registry demo now loads 200 breast-cancer trials (was 48): `catalogLimit` 200 and a new `maxCriteria` 12 in `config/demo-registry-2021.json`. 583 trials took about 10 s to the first result, over the 5 s budget, so the limit stays where the measured first result is under 5 s (3.5 s desktop, 4.0 s phone in `results/registry-demo-2021.json`, regenerated by the registry suite). Input borders are thin grey.
- The app now ships real data only. The 200-trial registry slice (`web/data/registry-2021.json`, 4.3 MB, 0.9 MB gzipped, 58,218 MeSH phrases for the note reader) and its service worker are committed, `npm run demo` and the Pages workflow serve them with no data download, and `npm run results:check` verifies that the seed reproduces. The four-trial fixture is now test-only (`npm run demo:fixture`, fixture e2e). Patient notes stay synthetic, because real patient notes cannot be published. `npm run demo:refresh` regenerates the seed from the local snapshot.
- Added the persistent Relate store judges can inspect: `store/ariadne-registry-2021.rl` (9.4 MB, 200 trials, 1,614 criteria, 8,059 MeSH concepts, no patient data), built by `npm run release` from the committed registry seed. Two builds of the same graph differ in bytes, so `npm run verify:store` opens the file read-only and compares its trials, criteria and MeSH links with `web/data/registry-2021.json`. README now follows the Devpost template (mode, why, what the graph models, where the data lives, keys and model). The full 48,714-trial snapshot is not in a store file yet: a single store of that size is estimated in the gigabytes, and the Aura seed command reads the 200-trial JSON and needs the owner's credentials.
- Added `npm run judge` (`src/cli/judge.ts`, `src/store/verify.ts`): one offline command that opens `store/ariadne-registry-2021.rl` read-only, compares it with the shipped seed, runs a Cypher question on it, answers the four sample patients in rolled-back transactions, repeats the run in a fresh graph and compares the verdict order digests with `results/judge-2021.json`. The record is generated by the command and replayed in `npm run results:check`. `verify:store` now shares the same store check.
- The Why view now has a "How Relate found this" panel under each proof. It shows the exact Cypher that walks the MeSH hierarchy from the note's facts to the trial's rule concepts, says the patient graph was loaded in a Relate transaction and rolled back, and counts the paths returned for that trial. The query text lives in `src/store/cypher.ts` and is the same string the engine runs.
- Added a generated "For judges" section at the top of the README (`tools/report-docs.mjs`, from `results/2021.json`, `results/judge-2021.json` and `results/lockedout-2021.json`): the NIST headline (NDCG@10 against keyword search, paired p, wins and losses), the three commands that need no data or key, and a table that maps each judging criterion to where it is answered. The generated scoreboard now also states that the NDCG@10 difference against keyword search is statistically significant, which the earlier text left out.
- Studied the four entries the owner named by reading their Devpost pages and READMEs and shallow-cloning their repositories as read-only data (nothing of theirs was installed or run). Adopted: a `JUDGE.md` with a five-minute path, a receipts table whose numbers are generated from the results files (`tools/report-docs.mjs`), a table of the Relate capabilities used with source links, `docs/SYSTEM_CARD.md`, and a judge step in the check workflow. Observed in their repositories: Witness has about 425 test functions, a 100% coverage gate, CodeQL and secret-scanning workflows and many small committed stores; Pedigree commits an 18.7 MB store of 249,684 models; Blind Flange has 149 test functions and two stores; Crosswalk has 218 test functions and a cold-start workflow. Ariadne has 458 tests and a 90% coverage gate.
- The registry demo catalog is now 500 real trials across nine conditions (breast, lung, colorectal and prostate cancer, diabetes, heart disease, stroke, kidney disease, lung disease) chosen by per-condition quotas in `config/demo-registry-2021.json` (`conditions`), plus a fifth synthetic patient with kidney disease and stroke. The registry first-result budget is 10 s; measured 5.3 s desktop and 6.3 s phone with a 1.4 MB gzipped seed. The committed `.rl` is 17.1 MB. `npm run judge` and `npm run check` pass; fixture and registry browser suites pass.
- UI pass: the trial table folds age, sex and phase into one column so it fits a laptop width; a filter box narrows the trial list by words and says how many trials show; the decision graph draws only the rules the note touches and says plainly when the note matches none; rule text uses the body font; the Home page leads with "Try a sample patient", which opens the first sample's results in one click, and a second button for pasting a note. Registry suite and fixture suite pass with 0 accessibility violations.
- Clarity pass after comparing every page with a rival dispatch board. Patient flow: sample buttons only fill the note and Find trials opens the results; results lead with four count tiles that filter (all, eligible, needs checking, ruled out), an "Ask about these next" strip that counts, over trials needing checking, which missing facts stay open in the most trials (`openFacts` in `src/web/insight.ts`, unit tested), and one toolbar; the trial table has three columns with ID, condition, age, sex, phase and status in a grey line under the title. Opening a trial shows the trial list on the left and a Summary tab first: the verdict in large type, one sentence of reason, and the facts that would settle it, each with Has it / Does not buttons that start a rehearsal. The rehearsal states its result at the top. Trial team runs on a 64-patient synthetic cohort (2^6 combinations of six cardiovascular and renal factors, `teamCohort` in the registry config) and hides rules that keep no one out behind a button. The sidebar gives each page a one-line purpose; Home says what each page is for; Check an AI has a three-step how-to and a Fill in an example button.
- `npm run ask` (`src/cli/ask.ts`, `src/mcp/assistant.ts`): a hosted model (OpenRouter, `deepseek/deepseek-v4.1-flash-1017`, key from `ARIADNE_LLM_API_KEY`) answers questions by calling the MCP tools. Tools that take a note take a synthetic sample patient id instead, so no note text reaches the model; at most six tool rounds; refuses without `--allow-remote`. Tested with a scripted model and end to end against a local fake endpoint; not yet run against OpenRouter. The web app still calls no model.
- Results show the verdict lists as tabs with counts, a condition and a phase filter and pages of 20; a "Closest to eligible" row lists the trials needing checking with the fewest open rules. The rehearsal states how the open-rule count and met exclusions move. Ask Ariadne can send typed questions to a provider the user chooses (OpenRouter, OpenAI, Anthropic, Gemini, Groq, Mistral, DeepSeek, local Ollama) with the user's own key, held in memory; the request carries the question, verdicts, rule text and fact names, never note text (`src/web/ai.ts`, unit tested; checked in a browser against a mocked endpoint, not yet against a live provider). `npm run ask` reads `.env`. The video script follows seven beats: problem, path, rehearsal with rollback, next steps, plain English, benchmark, reproduce.
