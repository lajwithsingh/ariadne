# Reader gold labels, 2021 development sample (WP4)

`reader-gold-2021.json` holds the asserted MeSH concepts for the 15 development topics that
`npm run reader:2021 -- --template` selected (seed `ariadne-reader-2021-v1`).

## Provenance

- Drafted by Claude (Anthropic, an AI model) on 2026-12-11 from the topic text in `topics2021.xml`
  and the MeSH 2025 descriptor and supplementary files, following the rules below.
- Drafted blind: the reader's output for these topics was not run or viewed before the file was frozen.
- Checked in a second pass by the same model (Claude) for consistency with these rules. No person
  and no clinician reviewed them. Report them as "AI-drafted reference labels, not clinician-reviewed"
  wherever the score appears (README, EVALUATION.md, Devpost).
- Frozen file SHA-256: `8d276ae4aec45e02270e99ba64733241dfc2685dc316751b6e97d2e808c00107` (141 labels).
- These 15 topics are the WP4 test set. Do not change the reader by looking at its errors on them.
  Improve it on the other 60 development topics, then score these 15 once.

## Rules

1. **Include** every clinical concept the note asserts about this patient as true now or in the past:
   diseases, disorders, signs and symptoms, named abnormal findings, therapeutic procedures and
   surgeries the patient has had, drugs and drug classes the patient takes or took, indwelling devices,
   pregnancy and menopause, and affirmed alcohol or tobacco use.
2. **Exclude**
   - negated concepts ("no fever", "denies chest pain", "negative history of smoking");
   - family history;
   - hedged or uncertain concepts ("likely", "probably", "suspected", "thought to be", "felt to have",
     "presumptive", "?"). A hedge on a cause does not remove the finding itself;
   - planned or recommended care ("will be treated with", "candidate for", "recommends");
   - diagnostic tests and imaging (CT, MRI, EEG, biopsy, cultures, diagnostic laparoscopy);
   - laboratory analytes and measured values (scored separately from concepts), and findings that
     exist only as an interpretation of a number (a blood pressure reading, "3+ protein", "high TSH");
   - anatomy on its own, demographics, organisms on their own, social history other than substance use.
3. **One descriptor per mention, the most specific the text supports.** Do not add ancestors.
   Use a precoordinated descriptor when MeSH has one ("Thyroid Cancer, Papillary"); otherwise site
   plus histology ("Pancreatic Neoplasms" + "Adenocarcinoma"). A regimen is its parts
   (R-CHOP = Rituximab + CHOP protocol).
4. **Wording.** When the text matches a MeSH heading or entry term, use that descriptor (so
   "depression" is Depression, not Depressive Disorder, and "insulin dependent diabetic" is
   Diabetes Mellitus, Type 1, its MeSH entry term). Map an abbreviation or a clinical synonym only
   when its meaning is unambiguous (HTN, CVA, XRT, phlegmon → Cellulitis, loss of appetite →
   Anorexia, spotting between menses → Metrorrhagia). Skip terms with no clear descriptor
   ("altered mental status", "rigors", "diaphoresis", "abdominal mass", "Kayser-Fleischer ring").
   When no exact descriptor exists, use the nearest broader one that is still a specific clinical
   concept ("microcytic anemia" → Anemia, "bone pain" → Musculoskeletal Pain), never a generic heading
   such as Pain or Disease.
5. Past and present both count as asserted. Resolution does not remove a concept ("urosepsis now
   resolved" is still asserted).

## Labels

| Topic | Asserted concepts |
| --- | --- |
| 42 | Pregnancy (D011247); Headache (D006261); Edema (D004487); Fatigue (D005221); Vitamins (D014815); Alcohol Drinking (D000428) |
| 51 | Pregnancy (D011247); Fever (D005334); Chills (D023341); Nausea (D009325); Vomiting (D014839); Dysuria (D053159); Flank Pain (D021501) |
| 9 | Intellectual Disability (D008607); Heart Failure (D006333); Epilepsy (D004827); Epilepsies, Partial (D004828); Seizures (D012640); Diazepam (D003975); Atrophy (D001284); Phenytoin (D010672); Phenobarbital (D010634); Depression (D003863) |
| 24 | Lower Urinary Tract Symptoms (D059411); Vitamin D (D014807) |
| 11 | Thyroid Cancer, Papillary (D000077273); Neoplasm Metastasis (D009362); Lymphatic Metastasis (D008207); Radiotherapy (D011878); Deglutition Disorders (D003680); Weight Loss (D015431); Lethargy (D053609); Iodine Radioisotopes (D007457); Herniorrhaphy (D059685); Tonsillectomy (D014068) |
| 55 | Tremor (D014202); Jaundice (D007565); Hepatomegaly (D006529); Splenomegaly (D013163); Muscle Hypotonia (D009123); Aggression (D000374); Hepatolenticular Degeneration (D006527) |
| 15 | Coronary Artery Disease (D003324); Fever (D005334); Abdominal Pain (D015746); Vomiting (D014839); Pancreatic Neoplasms (D010190); Adenocarcinoma (D000230); Anti-Bacterial Agents (D000900); Piperacillin, Tazobactam Drug Combination (D000077725); Ceftriaxone (D002443); Metronidazole (D008795); Angioplasty (D017130); Mitral Valve Prolapse (D008945); Atrial Fibrillation (D001281); Hyperlipidemias (D006949); Hypertension (D006973); Renal Insufficiency, Chronic (D051436); Anemia (D000740) |
| 32 | Vomiting (D014839); Diarrhea (D003967); Abdominal Pain (D015746); Fever (D005334); Chills (D023341); Anorexia (D000855); Pallor (D010167); Jaundice (D007565) |
| 65 | Diabetes Mellitus, Type 1 (D003922); Dyspnea (D004417); Fatigue (D005221); Cardiomyopathies (D009202); Insulin (D007328); Vitamin D (D014807) |
| 13 | Stroke (D020521); Urinary Bladder, Neurogenic (D001750); Catheters, Indwelling (D002408); Urinary Tract Infections (D014552); Sepsis (D018805); Vancomycin (D014640); Meropenem (D000077731); Ureteral Calculi (D014514); oxybutynin (C005419); Tolterodine Tartrate (D000068737); Klebsiella Infections (D007710); Pseudomonas Infections (D011552); Lymphoma, B-Cell, Marginal Zone (D018442); Rituximab (D000069283); CHOP protocol (C034587); Bell Palsy (D020330); Prostatic Hyperplasia (D011470); Hypertension (D006973); Intestinal Obstruction (D007415); Colostomy (D003125); Hepatitis C (D006526); Cryoglobulinemia (D003449); Lupus Erythematosus, Systemic (D008180); Myelitis, Transverse (D009188); Diabetes Mellitus, Type 1 (D003922) |
| 20 | Acne Vulgaris (D000152); Hirsutism (D006628); Menstruation Disturbances (D008599); Nipple Discharge (D000071936); Snoring (D012913); Headache (D006261); Acromegaly (D000172); Prognathism (D011378); Adenoma (D000236); Octreotide (D015282); Intrauterine Devices (D007434) |
| 58 | Abdominal Pain (D015746); Nausea (D009325); Vomiting (D014839); Fever (D005334); Appendicitis (D001064); Intestinal Perforation (D007416); Cellulitis (D002481) |
| 19 | Coronary Artery Disease (D003324); Myocardial Infarction (D009203); Hyperlipidemias (D006949); Hypertension (D006973); Tachycardia, Ventricular (D017180); Syncope (D013575); Arrhythmias, Cardiac (D001145); Bradycardia (D001919); Cardiopulmonary Resuscitation (D016887); Nausea (D009325) |
| 30 | Fatigue (D005221); Weight Gain (D015430); Metrorrhagia (D008796); Overweight (D050177); Hashimoto Disease (D050031); Thyroxine (D013974) |
| 26 | Abdominal Pain (D015746); Nausea (D009325); Vomiting (D014839); Hypercholesterolemia (D006937); Cesarean Section (D002585); Menopause (D008593); Fever (D005334); Leukocytosis (D007964); Gallstones (D042882) |

## Adjudication after the first scoring (2026-12-11)

The frozen labels above were scored once against the reader (precision 0.54, recall 0.70). The
review of disagreements found one gold error: topic 20 says "She is using IUD as her contraceptive
method", so Contraception (D003267) is asserted and was missing. It was added (142 labels). No other
label changed. A consistency pass then removed one label from topic 9 ("was felt to have focal
epilepsy" is hedged like "thought to be"), leaving 141. Because the reader's errors on these 15 topics were then studied, they are now the
**development** set (`reader-dev-2021.json`). The WP4 gate is scored on a separate 15-topic
**test** set, drafted blind by the same rules and scored once.
