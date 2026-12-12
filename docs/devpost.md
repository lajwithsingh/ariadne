# Ariadne

Clinical trial eligibility is buried in prose. The same rules that make it hard for patients to find a trial also make it hard for trial teams to see the effect of an exclusion.

Ariadne compiles registry criteria into a Relate graph. It reads a note on the device, follows MeSH relationships to the matching evidence, and evaluates eligibility with true, false and unknown. Open a verdict to see the exact rule, the patient fact and the graph path.

The Patient view animates the path from a note sentence through MeSH to the public rule. It verifies a hypothetical update before showing “One fact away.” Patients can switch explanation detail, move the screening date, and print a shortlist. Check an AI flags conflicting or unsupported claims using the same graph.

Trial team ranks exclusion costs, compares real registry peers, and shows synthetic cases on a clinic board. A temporary narrowing shows what the rule change would do to those cases. Evidence includes the historical snapshot diagnostic and can display changes from an owner-pulled Aura slice. [Historical snapshot analysis](../results/lockedout-2021.json) · [Aura workflow](AURA.md)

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

The earlier audited ranking failed Gate B. The updated development results and the historical reader decision are separate. [NIST benchmark output](../results/2021.json) · [Spent reader output](../results/reader-2021.json) · [Reader dev2 output](../results/reader-dev2-2021.json) · [Chia output](../results/chia.json)

### Historical offline compiler comparison

This archived cache-only score used the compiler and validator before the scope and demographic fixes. Both arms re-ranked the same preregistered 2021 BM25 candidates. The model arm included deterministic fallback.

| Arm | NDCG@10 | Excluded@10 |
| --- | ---: | ---: |
| Deterministic compiler | 0.667431 | 4.000000 |
| Model compiler with fallback | 0.691209 | 4.366667 |

Paired p for NDCG@10 = 0.205690.
Paired p for Excluded@10 = 0.086046.
The validator used deterministic fallback for 7454 of 21367 criteria. [Cache-only score artifact](../results/compiler-v2-2021.json)

The model arm placed more judged excluded trials in the top ten. Ariadne uses deterministic rules in the app.
<!-- scores:end -->

The app and the recording use 500 real ClinicalTrials.gov studies from the April 27, 2021 snapshot and labeled synthetic patient notes. The Pages workflow publishes that committed slice. The benchmark re-ranks NIST’s judged pools. Reader reference labels were drafted by AI and lack clinician review. Compound clinical qualifications may remain unresolved. The snapshot diagnostic covers one condition and matching development topics. [Demo data and terms](../DATA.md) · [Evaluation limits](../EVALUATION.md) · [Generated snapshot diagnostic](../results/lockedout-2021.json)

The paired agent and chatbot harnesses passed mock runs through local MCP. The live model measurements, the Chia model arm and the held-out benchmark remain pending. [Agent protocol](AGENT.md) · [Chatbot protocol](CLAIMS.md) · [Project status](PROGRESS.md)

Claude wrote the first versions of the readers, graph loaders, ranking, scoring and demo. Claude also drafted reference labels and independently audited the work. Codex developed and tested the compiler, evaluator, benchmarks, and browser demo. DeepSeek generated offline compiler responses in the pilot and cohort through OpenRouter. Relate evaluates the browser verdicts.

Ariadne explains trial rules. It is not medical advice.
