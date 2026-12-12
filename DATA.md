# Ariadne data

## Local setup

Use Node 22. From the repository root, download the source datasets and record their fingerprints.

```sh
npm ci
node tools/fetch-data.mjs data
node tools/fetch-data.mjs data --chia-only
npm run data:verify -- --write-manifest
npm run data:verify
```

The first command downloads the TREC inputs and builds the trial catalogs. Pass `--keep` to retain the snapshot ZIPs. The second command downloads both versions of the Chia annotations and checks them against the checksums published by figshare. `ARIADNE_DATA` can point the verifier and benchmark to a different directory.

`MANIFEST.json` records each artifact's path, source URL, byte count, SHA-256 digest and local file modification date. For the derived catalogs and missing-trials list, the URL points to the snapshot's download page. Manifest creation is a one-time baseline for a trusted local download. Subsequent verification reports missing or changed bytes and checks that the judged trials can be parsed. Keep the local download and its manifest together.

The verifier counts 2021 topic descriptions and cross-checks their IDs against the judgments. For 2022 it counts distinct judgment topic IDs and fingerprints the topic XML as raw bytes. The benchmark and exporter check the freeze before parsing 2022 descriptions.

If you downloaded the original WP0 inputs, run `node tools/fetch-data.mjs data --mesh-only` to add the matching MeSH supplementary records. Their pinned SHA-256 is in `tools/data-sources.json` and the dataset loader checks it before parsing. Supplementary drug selection uses unambiguous published names in eligibility criteria across the complete April 2021 registry snapshot and MeSH records named as components of recognized regimens. The noise audit uses the 2021 development criteria.

`npm run mesh:audit` regenerates the drug list and `results/mesh-2021.json`. Its frequency table counts the longest dictionary matches before pruning, including aliases shared by several concepts. Screening and treatment words, protocol references such as “appendix” and “arm,” and nonspecific biological terms such as “cell” and “tissue” are suppressed as standalone matches. Specific multiword phrases retain their mappings.

MeSH pharmacologic action fields supply class edges labelled `PA`. Published chemical tree positions supply the Anthracyclines relationships labelled `tree`. The graph keeps supplementary indexing cross-references distinct from class evidence. [NLM pharmacological action documentation](https://www.nlm.nih.gov/mesh/pa_abt.html) and [MeSH data element definitions](https://www.nlm.nih.gov/mesh/xml_data_elements.html).

`npm run parser:2021` evaluates the independently drafted criteria in `labels/parser-reference-2021.json` after verifying the guide hash. Each reported match pairs one predicted leaf with one expected leaf in the same criterion. Field values are canonicalized. Strict scoring requires exact verbatim spans, and the secondary score accepts intersecting spans. The window result reports counts only. The first report is preserved in `results/parser-atoms-2021-first.json`. The criterion wording comes from the April 2021 ClinicalTrials.gov snapshot. [ClinicalTrials.gov terms](https://clinicaltrials.gov/terms-conditions)

`npm run parser:2021 -- --diagnostics` reruns the earlier agent-written labels in `tests/fixtures/parser-gold-2021.json`. The compiler copies kind from the source section. Its polarity score is paired with the always-positive baseline. These checks are development diagnostics. The independent Chia report covers labelled entities, relations and exact projected trees over all criteria.

`npm run compile` writes deterministic 2021 rules to local `data/compiled-2021.jsonl` and records provenance counts in `results/compile-report.json`. The compile cache can replay validated offline expressions against matching prompts and model identities. Cache misses and rejected expressions use deterministic rules.

The model path accepts a provider tag, a dated model ID and a completion budget. The
pilot sends public registry criteria from the verified development reference set.
`npm run compile -- --pilot --dry-run --provider deepinfra/fp8` estimates the number of
requests, tokens, cost and duration. It reads public OpenRouter pricing without issuing
a completion or reading the API key. The duration uses printed latency and throughput
assumptions, the output cap and the requested `--concurrency`.
The live pilot uses the same invocation without `--dry-run` and reads the key and
required cumulative `ARIADNE_MAX_USD` cap from the operator's terminal environment.
The cohort requires the reviewed prompt hash and a complete pilot that improves strict
micro-F1 across concept, value and window fields. It uses the registered ranked candidates.
The pilot report records provider routing, the prompt hash, billed usage, fallback reasons and
side-by-side atom scores against the frozen development labels.
Raw rejected answers stay under `data/compiler-pilot-rejections/`.
`npm run compile -- --pilot --score --provider deepinfra/fp8` revalidates the
completed pilot cache and regenerates scores without model requests.

`npm run chia` scores the deterministic compiler on the development trial partition of the Figshare version 2 Without Scope archive. Entity scoring uses exact labelled spans for supported Chia entity types. Relation scoring compares Boolean edges and the presence of value, qualifier, temporal and negation modifiers on those spans. Exact projected-tree scoring covers the connected, representable subset and also reports coverage over all nonempty registry criterion lines. The registered one-time held-out score is in `results/chia-heldout.json`. The optional model comparison uses the development partition. [Chia annotation format](https://pmc.ncbi.nlm.nih.gov/articles/PMC7452886/#Sec11)

`npm run reader:2021` scores `labels/reader-dev-2021.json` and writes `results/reader-dev-2021.json`. Use `-- --split dev2` to score the spent 2021 test labels in `labels/reader-test-2021.json` and write `results/reader-dev2-2021.json`. Both use AI-drafted reference labels, not clinician-reviewed. These commands write aggregate strict and lenient scores. Lenient scoring allows one direct MeSH hierarchy edge in either direction, with each item matched at most once.

For the next authorized WP4 gate, `npm run reader:2021 -- --split test --gate-file reader-gate-2021.json --freeze-test` records the committed reader and input fingerprints. The local companion guide `data/reader-gate-2021.GUIDE.md` supplies the fresh label SHA-256. Run the same command without `--freeze-test` once after the cohort is ready. The runner checks that the cohort is disjoint from both development sets and reserves a local seal before processing the held-out notes. It writes aggregate scores to `results/reader-gate-2021.json`. Strict precision and recall must each reach 0.85. The original `results/reader-2021.json` records the spent gate. The reader resolves year-only mentions against January 1 of that year.

`npm run reader:audit-words` measures document frequency in the full April 2021 eligibility snapshot for single-word MeSH aliases. Preferred names always survive the frequency filter. `src/core/reader-stopwords-2021.json` records the restored headings and the reasons, the current preferred-heading removal list, and the exact changes when each threshold is halved or doubled.

The historical thresholds of 0.002 and 0.00002 represent one trial in 500 and one trial in 50,000. They were heuristic screens for frequent entry aliases and behavioral vocabulary respectively, selected after development errors were available. Neither frequency nor the historical cutoffs establishes whether a descriptor is clinically relevant. The thresholds remain fixed for alias review and have no effect on preferred headings or multiword matches.

`npm run test:mutation` uses StrykerJS with Vitest on the evaluator, units, calendar arithmetic, numeric parsing, ranking, metrics and NIST scoring. `npm run mutation:report` writes aggregate results to `results/mutation.json`. StrykerJS is an Apache-2.0 development dependency. [StrykerJS license](https://github.com/stryker-mutator/stryker-js/blob/master/LICENSE)

The repository tracks the Relate browser bundle and dependencies needed for its graph.
`npm run demo` serves the static shell. `npm run web` regenerates the integrity manifest and browser bundles
after browser or shared core changes. `npm run results:check` replays deterministic reports
and browser assets in a scratch checkout. Use `npm run results:refresh` to regenerate
the artifacts after an authorized change.

The committed browser seed `web/data/registry-2021.json` holds 500 real trials from the ClinicalTrials.gov snapshot dated
April 27, 2021, with MeSH 2025 vocabulary. `npm run demo` serves it with no data download. Ariadne keeps the priority IDs and
the slice size in `config/demo-registry-2021.json` and fills the rest with 2021
judged breast-cancer records in registry-ID order. The exporter projects trial
metadata and status, splits the eligibility text into verbatim criteria, and
compiles those criteria with MeSH mappings. The registry view loads the MeSH neighborhood of the
selected study concepts, rule atoms and synthetic sample facts. `npm run demo:refresh` regenerates the seed from the
downloaded snapshot, and `npm run results:check` verifies that the committed seed reproduces. The bundled four-trial
fixture remains a test fixture and runs with `npm run demo:fixture`. [ClinicalTrials.gov terms](https://clinicaltrials.gov/about-site/terms-conditions)

## Compiled evidence

Apply `schema/migrations/002-compiled-rules.cypher` to an existing store. For a new store,
`applySchema` already includes the migration. Load concepts and trials, then call
`loadCompiledRules` inside a write transaction. Roll back the write if a referenced trial
or concept is missing. To evaluate a patient graph, load it and call
`evaluateStoredTrials` inside a transaction that always rolls back. For repeated requests
against a fixed pool, call `prepareStoredTrials` before opening any patient transaction.
Each evaluation reads the current patient evidence. Prepare again after a rule or concept
link changes. Proofs stay in memory with the calling application.

`npm run evaluator:evidence` measures evidence retrieval plus evaluation over the largest
2021 pool by registry ID, using a hand-built patient graph. It writes
`results/evaluator-evidence-2021.json`. The command uses judgment file IDs to size the
workload and does not score rankings or open topic descriptions. The report lists graph
loading, pool preparation and patient evidence timings separately.

## NIST 2021 development benchmark

`npm run bench -- --split 2021 --tune` builds the 2021 judged pools and selects the
study-condition weight by full-method NDCG@10. It writes the selected weight, per-topic
metrics, the ablation table, and forty ranked error examples. The benchmark projects
compiled rules once into an in-memory index and uses Relate for candidate facts and
study-condition paths. The browser loads the same form of compiled rule into Relate.

The full method ranks the three eligibility states first, then normalized BM25 plus
the study-condition signal, then the number of unknown clauses. The exact-concept, no-class,
no-window and unknown-as-true ablations share the same patient evidence. The unknown-as-true
ablation is a diagnostic only. Gate B compares full excluded@10 with BM25 and full
NDCG@10 with exact-concept. A failed gate still writes the generated reports and exits
nonzero. The compiler v2 comparison uses its own registered 2021 cohort.

The evaluation re-ranks judged pools. It does not measure retrieval over the full snapshot.
The freeze and 2022 run require the owner's approval.

## Sources and usage terms

| Dataset | Ariadne's use | Attribution and terms |
| --- | --- | --- |
| TREC Clinical Trials 2021 and 2022 | Public evaluation topics and relevance judgments from the National Institute of Standards and Technology (NIST). | [NIST track data](https://trec.nist.gov/data/trials.html) and [NIST data use and citation terms](https://www.nist.gov/open/license). |
| ClinicalTrials.gov snapshot of April 27, 2021 | Original study records for judged trials and a compact copy of the full snapshot. Study status and eligibility text reflect the snapshot date. | ClinicalTrials.gov is the source. [TREC snapshot](https://www.trec-cds.org/2021.html#documents) and [ClinicalTrials.gov terms](https://clinicaltrials.gov/terms-conditions). |
| Medical Subject Headings (MeSH), 2025 ASCII descriptors | Vocabulary and hierarchy from the U.S. National Library of Medicine (NLM). The manifest identifies the source edition. | [NLM 2025 archive](https://nlmpubs.nlm.nih.gov/projects/mesh/2025/asciimesh/) and [NLM MeSH terms](https://www.nlm.nih.gov/databases/download/terms_and_conditions_mesh.html). NLM provides MeSH free of charge and requires attribution and edition disclosure when redistributing an older release. |
| Chia Annotated Datasets, version 2 | Brat annotations released by Fabrício Kury and colleagues for comparing eligibility-rule compilers. | [figshare release](https://doi.org/10.6084/m9.figshare.11855817.v2) and [companion paper](https://doi.org/10.1038/s41597-020-00620-0). [BigBio lists CC BY 4.0](https://github.com/bigscience-workshop/biomedical/issues/282). The figshare API leaves its licence field blank, so confirm redistribution rights with the dataset publisher before bundling the archives. |

The downloaded datasets remain in the local `data/` directory, which Git ignores. Pasted patient notes only enter the in-memory matching transaction.
