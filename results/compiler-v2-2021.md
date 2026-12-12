# NIST 2021 paired compiler comparison

Each arm re-ranks the same top 25 BM25 candidates per registered topic. The main 2021 benchmark uses the full judged pools.

| Arm | NDCG@10 | Excluded@10 |
| --- | ---: | ---: |
| Deterministic compiler | 0.667431 | 4.000000 |
| Model compiler with fallback | 0.691209 | 4.366667 |

| Paired comparison | p-value | Wins | Losses | Ties |
| --- | ---: | ---: | ---: | ---: |
| ndcg10 | 0.205690 | 14 | 10 | 6 |
| excluded10 | 0.086046 | 2 | 9 | 19 |

The validator used deterministic fallback for 7454 of 21367 criteria.
OpenRouter reported 13353904 input tokens and 2791814 output tokens, including 0 reasoning tokens. Billed spend was $1.182575.
