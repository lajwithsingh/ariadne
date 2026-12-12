# 2021 ranking error analysis

NIST labelled each example eligible. Demotions fell out of the keyword top ten. Misses were outside both top tens.

Each error is assigned one observed cause from the decision and ablation outcomes. These counts describe system behavior, with no independent adjudication of the underlying cause.

Ariadne explains trial rules. It is not medical advice.

## All errors by cause

| Observed contributing cause | Wrong demotions | Misses |
| --- | ---: | ---: |
| A compiled exclusion evaluated true | 45 | 574 |
| Exclusion depends on MeSH hierarchy | 12 | 188 |
| Exclusion depends on a drug-class path | 2 | 15 |
| Exclusion depends on time-window evaluation | 0 | 1 |
| Lower topical rank or an unmet inclusion | 0 | 12 |
| Registry age or sex mismatch | 1 | 58 |
| Registry age or sex unconfirmed | 0 | 201 |
| Unknown rule has no linked patient fact | 0 | 126 |
| Unknown rule has no resolved concept | 39 | 4026 |
| **Total** | **99** | **5201** |

Each sample takes up to 20 cases in ascending SHA-256 order of the JSON tuple (seed, topic ID, trial ID), with seed `ariadne-nist-errors-v2`.

## Sampled wrong demotions

| Topic | Trial | Keyword rank | Full rank | Rule state | Observed contributing cause | Rule |
| --- | --- | ---: | ---: | --- | --- | --- |
| 41 | NCT00029666 | 3 | 422 | ruled_out | A compiled exclusion evaluated true | NCT00029666#11 |
| 38 | NCT02110706 | 10 | 302 | ruled_out | A compiled exclusion evaluated true | NCT02110706#34 |
| 60 | NCT03758222 | 6 | 39 | needs_checking | Unknown rule has no resolved concept | NCT03758222#1 |
| 36 | NCT04116905 | 2 | 201 | needs_checking | Unknown rule has no resolved concept | NCT04116905#2 |
| 47 | NCT01253512 | 5 | 437 | ruled_out | A compiled exclusion evaluated true | NCT01253512#14 |
| 59 | NCT01397162 | 2 | 245 | ruled_out | A compiled exclusion evaluated true | NCT01397162#7 |
| 70 | NCT01392963 | 5 | 97 | needs_checking | Unknown rule has no resolved concept | NCT01392963#1 |
| 36 | NCT04608136 | 3 | 203 | needs_checking | Unknown rule has no resolved concept | NCT04608136#1 |
| 46 | NCT01498419 | 10 | 388 | ruled_out | A compiled exclusion evaluated true | NCT01498419#43 |
| 23 | NCT00784758 | 5 | 297 | ruled_out | Exclusion depends on MeSH hierarchy | NCT00784758#38 |
| 5 | NCT00180518 | 7 | 380 | ruled_out | A compiled exclusion evaluated true | NCT00180518#31 |
| 48 | NCT03824912 | 2 | 311 | ruled_out | A compiled exclusion evaluated true | NCT03824912#14 |
| 50 | NCT02203318 | 1 | 207 | ruled_out | Registry age or sex mismatch | — |
| 56 | NCT03439709 | 1 | 226 | ruled_out | A compiled exclusion evaluated true | NCT03439709#7 |
| 12 | NCT01811537 | 7 | 134 | needs_checking | Unknown rule has no resolved concept | NCT01811537#2 |
| 36 | NCT00937638 | 10 | 207 | needs_checking | Unknown rule has no resolved concept | NCT00937638#2 |
| 19 | NCT00708786 | 6 | 118 | needs_checking | Unknown rule has no resolved concept | NCT00708786#1 |
| 5 | NCT02536378 | 1 | 376 | ruled_out | A compiled exclusion evaluated true | NCT02536378#42 |
| 12 | NCT02771275 | 10 | 202 | ruled_out | A compiled exclusion evaluated true | NCT02771275#12 |
| 6 | NCT03497806 | 4 | 91 | needs_checking | Unknown rule has no resolved concept | NCT03497806#1 |

## Sampled misses

| Topic | Trial | Keyword rank | Full rank | Rule state | Observed contributing cause | Rule |
| --- | --- | ---: | ---: | --- | --- | --- |
| 25 | NCT04707287 | 397 | 252 | needs_checking | Unknown rule has no resolved concept | NCT04707287#1 |
| 5 | NCT03574636 | 62 | 218 | needs_checking | Registry age or sex unconfirmed | — |
| 5 | NCT02759653 | 188 | 72 | needs_checking | Registry age or sex unconfirmed | — |
| 8 | NCT00281931 | 421 | 398 | needs_checking | Unknown rule has no resolved concept | NCT00281931#1 |
| 28 | NCT03474575 | 369 | 203 | needs_checking | Unknown rule has no resolved concept | NCT03474575#2 |
| 65 | NCT03720197 | 535 | 165 | needs_checking | Unknown rule has no resolved concept | NCT03720197#2 |
| 28 | NCT00298389 | 77 | 37 | needs_checking | Unknown rule has no resolved concept | NCT00298389#2 |
| 67 | NCT04232865 | 298 | 241 | needs_checking | Unknown rule has no resolved concept | NCT04232865#1 |
| 37 | NCT04236544 | 363 | 174 | needs_checking | Unknown rule has no resolved concept | NCT04236544#2 |
| 45 | NCT00056433 | 81 | 56 | needs_checking | Unknown rule has no resolved concept | NCT00056433#1 |
| 58 | NCT04755179 | 38 | 220 | ruled_out | A compiled exclusion evaluated true | NCT04755179#10 |
| 25 | NCT01245712 | 29 | 387 | ruled_out | A compiled exclusion evaluated true | NCT01245712#20 |
| 52 | NCT01025583 | 178 | 380 | ruled_out | Registry age or sex mismatch | — |
| 12 | NCT03609931 | 52 | 23 | needs_checking | Unknown rule has no resolved concept | NCT03609931#1 |
| 56 | NCT04066569 | 20 | 14 | needs_checking | Unknown rule has no resolved concept | NCT04066569#1 |
| 25 | NCT01816555 | 256 | 164 | needs_checking | Unknown rule has no resolved concept | NCT01816555#1 |
| 26 | NCT02803788 | 232 | 399 | ruled_out | Registry age or sex mismatch | — |
| 22 | NCT04249479 | 37 | 78 | needs_checking | Unknown rule has no resolved concept | NCT04249479#1 |
| 24 | NCT03191734 | 96 | 146 | needs_checking | Unknown rule has no resolved concept | NCT03191734#1 |
| 60 | NCT02245555 | 501 | 439 | needs_checking | Unknown rule has no resolved concept | NCT02245555#1 |
