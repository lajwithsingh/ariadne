# WP2 independent atom labels (2021)

Provenance: independently AI-drafted reference labels, not clinician-reviewed. Claude drafted them from the criterion text alone (trial id, section and wording from `data/parser-sample-2021.json`). The compiler was never run on these 50 criteria before the labels were written, and the labels are not edited after scoring.

Frozen file SHA-256: `8c4b97b8569737c466e28afe5762b3a1ab2a0411150c0f4a2b8fc538544b4aee`

Concept ids come from the MeSH 2025 files in `data/` (descriptor headings and entry terms; one supplementary concept, bulevirtide C000718249). Every id was resolved by lookup, not typed from memory.

## Conventions

- **Span.** The smallest contiguous verbatim text that states the leaf in full. A plain concept leaf uses just the mention ("pulmonary embolism"). A leaf with a value or window uses the mention together with its comparison or window phrase ("FEV1 < 80% predicted", "1 year post kidney transplant"), so concept, value and window of one leaf share a span.
- **Concept.** The nearest MeSH descriptor for the mention. Generic wording uses the generic descriptor, never a guess at a narrower one. Non-clinical leaves with no descriptor have no concept (age, sex, and ratios such as FEV1/FVC).
- **Value.** `{cmp, v, v2?, unit}` in that key order. Ranges are `between` with `v2`. Units follow `src/core/units.ts` where the table has one ("year", "%", "mmHg", "day"); otherwise the surface unit ("mL", "m/s").
- **Window.** `{within|since: {n, unit}}`, labelled only when the rule is relative to the patient's reference date.
- **Duplicates.** One label per mention that a rule could separately assert (sample 3 labels "DVT" and "deep venous thrombosis" separately; sample 43 labels "hearing loss" twice).

## Not labelled, on purpose

- Study participation, consent-to-participate wording, ability-to-comply wording and the ASA class: samples 2, 5, 18 and 48. They have no clinical atom and empty atom lists.
- Windows measured from another event rather than the patient's date (sample 5 "within one month of genital sample collection", sample 32 "within 24 hours prior to T-cell infusion").
- Grade and score thresholds with no unit in the table (CTC grade, Fontaine, Rutherford, CARS).

## Known limits

- **One window label only.** The window score is not interpretable. Report its counts and nothing more.
- **Exact span match.** The scorer matches `[span, field]` exactly, so a boundary difference ("therapeutic anticoagulation" against "anticoagulation") counts as a miss in both directions. Report an overlap-based score beside it.
- **Judgement calls**, most likely to be argued with: sample 3 (treatment duration labelled as a value), 16 (limb ischemia mapped to Peripheral Arterial Disease), 22 (antibody leaves), 28 (m/s is not in the unit table), 32 (six organ-system leaves), 45 (alcohol mapped to Alcohol Drinking).
