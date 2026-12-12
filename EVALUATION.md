# Evaluation

## Ranking

The NIST development run re-ranks the judged pools for the 2021 topics. BM25 indexes the judged registry corpus for that split. The evaluator orders eligible trials first, then trials that need checking, then ruled-out trials. Within each group, it uses topical relevance and unresolved criteria. Excluded@10 counts judged excluded trials in the first ten positions. NDCG@10 measures graded relevance in the same positions.

The 2021 report records all ablations and paired randomization tests. The earlier audited run failed Gate B. The updated development run passed both numerical criteria. The paired differences in Excluded@10 versus BM25 and NDCG@10 versus exact matching were not statistically significant. The historical TREC setup measured registry retrieval. Ariadne evaluates re-ranking within judged pools. [Generated results](results/2021.md) · [Development error analysis](results/errors-2021.md)

## Reader and compiler

The reader reports strict asserted-concept matches alongside a diagnostic score that allows one MeSH hierarchy step. The held-out reader gate failed under the strict criterion. The original test split has since become development split dev2. Its reference labels were AI-drafted. [Reader scoring and split controls](DATA.md)

Chia evaluates the projection of the deterministic compiler into annotated entities and relations. The historical offline compiler cohort compared deterministic and model-assisted rules on identical, preregistered BM25 candidates. The model arm fell back to the deterministic compiler where validation failed. The paired report preserves the cache-only scores under that revision of the validator. The current deterministic app uses the subsequent scope and demographic safeguards. [Chia report](results/chia.json) · [Cohort registration](config/model-cohort-2021.json) · [Historical cohort output](results/compiler-v2-2021.json)

A historical demo spot check exposed a false exclusion when the compiler reduced “Bilateral invasive breast cancer” in trial NCT00129376 to a general breast cancer concept. The corresponding regression now requires evidence of bilaterality and invasiveness. Other qualifications can still fall outside the supported grammar. Trial teams need to verify the original requirement and the linked evidence.

## Historical snapshot diagnostic

The snapshot command scans the entire compact registry archive and retains trials
studying the demo's breast-neoplasm heading or its descendants. It reads all
2021 development notes locally and evaluates the retained trials only for notes
with a documented concept in that scope. The report includes the compiled
fingerprint, outcome counts, grouped exclusions and sampled public criterion
wording. These counts reflect a single MeSH condition, matching development
topics, and the current compiler and reader. Compound restrictions can remain
unresolved, and these counts cannot establish a clinical exclusion rate. The
post-fix spot check still surfaced rule shapes that require source review,
including a multi-sentence malignancy exception (`NCT04313075#28`) and a
section heading scored like a criterion (`NCT03761914#72`). The source-checked
showcase uses a separate study with a complete, simple registry rule. [Historical scope and counts](results/lockedout-2021.json)

## Reproduction

Use Node 22. With the local source datasets described in [DATA.md](DATA.md), run `npm run results:check` to rebuild and compare the deterministic development artifacts in isolation. `npm run docs:results` renders the submission tables from those files and the archived score reports. The historical browser suite records desktop and phone axe, overflow, print and navigation-to-first-card timings in `results/registry-demo-2021.json`. [Replay commands](docs/PUBLISH.md)

The held-out 2022 benchmark requires owner approval. The repository records the freeze and one-time run commands in the publishing guide. The chatbot and agent mocks verify the harnesses. Live runs of the registered models and the Chia model arm remain unmeasured. [Publishing guide](docs/PUBLISH.md) · [Chatbot protocol](docs/CLAIMS.md) · [Agent protocol](docs/AGENT.md)
