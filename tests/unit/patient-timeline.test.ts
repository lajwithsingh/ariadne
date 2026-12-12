import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { scoreReaderNotes } from "../../src/bench/reader.js";
import { buildMeshGraph, DEFAULT_BRANCHES, parseAsciiMesh } from "../../src/core/mesh.js";
import { readAge, readPatientGraph } from "../../src/core/patient.js";

const fixtures = join(import.meta.dirname, "../fixtures");
const mesh = buildMeshGraph(
  parseAsciiMesh(`${readFileSync(join(fixtures, "mesh-mini.bin"), "latin1")}
*NEWRECORD
MH = Anthracyclines
UI = D018943
MN = D04.615.562.050
*NEWRECORD
MH = Doxorubicin
UI = D004317
MN = D04.615.562.050.200.175
`),
);
const ref = "2021-04-27";

const clinicalVocabulary = buildMeshGraph(
  [
    ["D000005", "Abdomen", "A01"],
    ["D010808", "Physical Examination", "E01.370.600"],
    ["D001706", "Biopsy", "E01.370.388.100", "E04.074"],
    ["D010535", "Laparoscopy", "E01.370.388.250.520", "E04.502.250.520"],
    ["D000359", "Aftercare", "E02.760.169.063"],
    ["D006400", "Hematocrit", "E01.370.225.625.400"],
    ["D005334", "Fever", "C23.888.119.344"],
    ["D023341", "Chills", "C23.888.208"],
    ["D015746", "Abdominal Pain", "C23.888.592.612.054"],
    ["D009325", "Nausea", "C23.888.821.710"],
    ["D014839", "Vomiting", "C23.888.821.937"],
    ["D053159", "Dysuria", "C23.888.942.343"],
    ["D005765", "Esophagitis", "C06.405.117.608"],
    ["D000038", "Abscess", "C01.830.025"],
    ["D001062", "Appendectomy", "E04.210.078"],
    ["D007434", "Intrauterine Devices", "E07.190.250.510"],
    ["D010138", "Pacemaker, Artificial", "E07.305.250.750"],
    ["D002408", "Catheters, Indwelling", "E07.132.500"],
    ["D000428", "Alcohol Drinking", "F01.145.317.269"],
    ["D012907", "Smoking", "F01.145.805"],
    ["D001172", "Arthritis, Rheumatoid", "C05.550.114.154"],
    ["D007457", "Iodine Radioisotopes", "D01.268.380.400.500.496"],
    ["D021501", "Flank Pain", "C23.888.592.612.386"],
    ["D000230", "Adenocarcinoma", "C04.557.470.200.025"],
    ["D010190", "Pancreatic Neoplasms", "C04.588.274.761"],
    ["D006529", "Hepatomegaly", "C06.552.416"],
    ["D013163", "Splenomegaly", "C23.300.775.750"],
    ["D050031", "Hashimoto Disease", "C19.874.871"],
    ["D013966", "Thyroiditis", "C19.874.788"],
    ["D000069283", "Rituximab", "D27.505.954.248"],
    ["D003325", "Aspirin", "D27.505.954"],
    ["D004860", "Erythromycin", "D27.505.954"],
    ["D005947", "Glucose", "D09.947.875.359.448"],
    ["D001786", "Blood Glucose", "D09.947.875.359.448.500"],
    ["D001639", "Bicarbonates", "D01.029.240"],
    ["D002793", "Cholecystectomy", "E04.210.250"],
    ["D004358", "Drug Therapy", "E02.319"],
    ["D011878", "Radiotherapy", "E02.815"],
    ["D006435", "Renal Dialysis", "E02.870"],
    ["D006493", "Heparin", "D09.698.373.400", "D27.505.954"],
    ["D004828", "Epilepsies, Partial", "C10.228.140.490.360"],
    ["D004827", "Epilepsy", "C10.228.140.490"],
    ["D006333", "Heart Failure", "C14.280.434"],
    ["D054144", "Heart Failure, Diastolic", "C14.280.434.380"],
    ["D002318", "Cardiovascular Diseases", "C14"],
    ["D005853", "Gestures", "F01.145.209"],
    ["D003643", "Death", "C23.550.260"],
    ["D001007", "Anxiety", "F01.470.132"],
    ["D005239", "Fear", "F01.470.361"],
    ["D010200", "Panic", "F01.470.361.585"],
    ["D057565", "Apathy", "F01.470.137"],
    ["D066249", "Craving", "F01.658.293.195"],
    ["D013894", "Thirst", "F01.658.293.787"],
    ["D006815", "Hunger", "F01.658.293.391"],
    ["D003448", "Crying", "F01.145.209.530.258"],
    ["D006117", "Grief", "F01.470.142.110"],
    ["D001601", "Bereavement", "F01.470.142"],
    ["D008132", "Loneliness", "F01.470.713"],
    ["D060845", "Hoarding", "F01.145.493"],
    ["C034587", "CHOP protocol"],
    ["C000017", "A 17", ""],
  ]
    .map(([ui, name, ...trees]) => ({
      ui,
      name,
      trees: trees.filter(Boolean),
      entries:
        (
          {
            D004828: ["Focal seizure disorder"],
            D004827: ["Focal seizure disorder"],
            D002318: ["CVD"],
            D004358: ["chemotherapy"],
            D006435: ["hemodialysis"],
          } as Record<string, string[]>
        )[ui] ?? [],
    }))
    .concat([{ ui: "D008192", name: "Deception", trees: ["F01.145.813.157"], entries: ["Lying"] }]),
  [...DEFAULT_BRANCHES, "D01.029.240"],
);

test.each([
  ["The patient has diabetes mellitus.", "D003920", "present"],
  ["The patient denies diabetes mellitus.", "D003920", "absent"],
  ["The patient may have diabetes mellitus.", "D003920", "possible"],
  ["The patient previously had a heart attack.", "D009203", "past"],
  ["The patient's mother had diabetes mellitus.", "D003920", "family"],
] as const)("keeps the documented certainty in a synthetic note", (text, concept, certainty) => {
  const result = readPatientGraph("fixture", text, ref, mesh);
  expect(result.facts.find((fact) => fact.concept === concept)?.certainty).toBe(certainty);
  for (const { span } of result.facts) expect(text).toContain(span);
  expect(result).not.toHaveProperty("text");
});

test.each([
  ["The patient had a heart attack two years ago.", "2021-04-27", "2019-04-27", 731],
  ["In 2019 the patient had a heart attack.", "2021-04-27", "2019-01-01", 847],
  ["The patient had a heart attack last month.", "2020-03-31", "2020-02-29", 31],
  ["The patient had a heart attack on 2021-04-25.", "2021-04-27", "2021-04-25", 2],
  ["The patient had a heart attack 12 weeks ago.", "2021-04-27", "2021-02-02", 84],
])("resolves each explicit date against the supplied reference date", (text, refDate, at, agoDays) => {
  const fact = readPatientGraph("fixture", text, refDate, mesh).facts.find(({ concept }) => concept === "D009203");
  expect(fact).toMatchObject({ certainty: "past", when: { at, agoDays } });
});

test("keeps a dated past event distinct from a current condition in another clause", () => {
  const note = "The patient had a heart attack two years ago and currently has diabetes mellitus.";
  const facts = readPatientGraph("fixture", note, ref, mesh).facts;
  expect(facts.find(({ concept }) => concept === "D009203")).toMatchObject({ certainty: "past" });
  expect(facts.find(({ concept }) => concept === "D003920")).toEqual({
    concept: "D003920",
    certainty: "present",
    span: "diabetes mellitus",
  });
});

test("distinguishes a dated chronic diagnosis from one explicitly resolved", () => {
  const current = readPatientGraph("fixture", "Diagnosed with diabetes mellitus 7 years ago.", ref, mesh);
  expect(current.facts).toContainEqual({
    concept: "D003920",
    certainty: "present",
    span: "diabetes mellitus",
    when: { at: "2014-04-27", agoDays: 2557 },
  });
  const resolved = readPatientGraph("fixture", "Diabetes mellitus has resolved.", ref, mesh);
  expect(resolved.facts).toContainEqual({ concept: "D003920", certainty: "past", span: "Diabetes mellitus" });
});

test("does not share negation or family context across a contrast boundary", () => {
  const note = "Mother denies diabetes mellitus, but the patient has diabetes mellitus.";
  const facts = readPatientGraph("fixture", note, ref, mesh).facts.filter(({ concept }) => concept === "D003920");
  expect(facts.map(({ certainty }) => certainty)).toEqual(["family", "present"]);
});

test("reads multiple decimal measurements with known units without treating periods as sentence ends", () => {
  const note = "HbA1c 8.2% and serum creatinine 1.4 mg/dL.";
  expect(readPatientGraph("fixture", note, ref, mesh).facts).toEqual([
    { concept: "D006442", certainty: "present", span: "HbA1c", value: { v: 8.2, unit: "%" } },
    { concept: "D003404", certainty: "present", span: "serum creatinine", value: { v: 1.4, unit: "mg/dL" } },
  ]);
});

test("derives a requested drug class with the original span and assertion", () => {
  const note = "The patient takes doxorubicin.";
  const graph = readPatientGraph("fixture", note, ref, mesh, { includeDrugClasses: true });
  expect(graph.facts).toEqual([
    { concept: "D004317", certainty: "present", span: "doxorubicin" },
    { concept: "D018943", certainty: "present", span: "doxorubicin" },
  ]);
});

test("keeps case-sensitive clinical shorthand grounded to the original note", () => {
  expect(readPatientGraph("fixture", "Prior MI.", ref, mesh).facts).toContainEqual({
    concept: "D009203",
    certainty: "past",
    span: "MI",
  });
  expect(readPatientGraph("fixture", "Mild mi.", ref, mesh).facts).toEqual([]);
});

test("uses actual age units and requires a valid explicit reference date", () => {
  expect(readAge("A patient aged 6 months")).toBe(0.5);
  expect(readAge("A 2-week-old patient")).toBeCloseTo(2 / 52.1775);
  expect(() => readPatientGraph("fixture", "Synthetic note", "2021-02-31", mesh)).toThrow(
    "explicit ISO reference date",
  );
});

test("scores only affirmed current and past facts and keeps note text out of the report", () => {
  const note =
    "private-fixture-token. The patient had a heart attack two years ago and denies diabetes mellitus. The patient takes doxorubicin. HbA1c 8.2%.";
  const score = scoreReaderNotes(
    new Map([["fixture", note]]),
    [
      {
        topic: "fixture",
        refDate: ref,
        asserted: ["D009203", "D004317", "D999999"],
      },
    ],
    mesh,
  );
  const exact = { correct: 2, precision: 1, recall: 2 / 3, f1: 0.8 };
  expect(score).toEqual({ topics: 1, predicted: 2, expected: 3, strict: exact, lenient: exact });
  expect(JSON.stringify(score)).not.toContain("private-fixture-token");
});

test("matches direct hierarchy neighbors one-to-one even when an exact match must be reassigned", () => {
  const graph = {
    ...mesh,
    broader: [
      { from: "D009203", to: "D003920" },
      { from: "D009203", to: "D099991" },
      { from: "D099991", to: "D099992" },
    ],
  };
  const topics = new Map([["fixture", "Heart attack. Diabetes mellitus."]]);
  const score = (asserted: string[]) => scoreReaderNotes(topics, [{ topic: "fixture", refDate: ref, asserted }], graph);
  expect(score(["D009203", "D099991"])).toMatchObject({ strict: { correct: 1 }, lenient: { correct: 2 } });
  expect(score(["D009203"])).toMatchObject({ strict: { correct: 1 }, lenient: { correct: 1 } });
  expect(score(["D099992"])).toMatchObject({ strict: { correct: 0 }, lenient: { correct: 0 } });
});

test.each([
  ["Physical examination of the abdomen. Biopsy, laparoscopy and aftercare. Hematocrit.", []],
  [
    "Negative for abdominal pain, nausea, vomiting, a change in bowel habits, fever and dysuria.",
    [
      ["D015746", "absent"],
      ["D009325", "absent"],
      ["D014839", "absent"],
      ["D005334", "absent"],
      ["D053159", "absent"],
    ],
  ],
  [
    "Non-bloody vomiting, fever, chills and abdominal pain.",
    [
      ["D014839", "present"],
      ["D005334", "present"],
      ["D023341", "present"],
      ["D015746", "present"],
    ],
  ],
  [
    "No chills, but reports fever likely due to an abscess. Esophagitis stage IV?",
    [
      ["D023341", "absent"],
      ["D005334", "present"],
      ["D000038", "possible"],
      ["D005765", "possible"],
    ],
  ],
  [
    "Didn't have an IUD. Unable to perform appendectomy.",
    [
      ["D007434", "absent"],
      ["D001062", "absent"],
    ],
  ],
  [
    "Candidate for appendectomy. Transferred for appendectomy. Recommends elective appendectomy. Will be treated with radioiodine.",
    [],
  ],
  [
    "Underwent appendectomy. Received radioiodine.",
    [
      ["D001062", "present"],
      ["D007457", "present"],
    ],
  ],
  ["A 17-year-old on RA. Another patient has RA.", [["D001172", "present"]]],
  [
    "Hashimoto’s thyroiditis and pain in the flank. Pancreatic adenocarcinoma with hepatosplenomegaly.",
    [
      ["D050031", "present"],
      ["D021501", "present"],
      ["D000230", "present"],
      ["D010190", "present"],
      ["D006529", "present"],
      ["D013163", "present"],
    ],
  ],
  [
    "Current smoker. Drinks alcohol. Has a pacemaker, IUD and indwelling catheter.",
    [
      ["D012907", "present"],
      ["D000428", "present"],
      ["D010138", "present"],
      ["D007434", "present"],
      ["D002408", "present"],
    ],
  ],
  [
    "Received R-CHOP chemotherapy.",
    [
      ["D000069283", "present"],
      ["C034587", "present"],
    ],
  ],
] as const)("extracts only supported assertions from synthetic case %#", (note, expected) => {
  const { facts } = readPatientGraph("fixture", note, ref, clinicalVocabulary);
  expect(facts.map(({ concept, certainty }) => [concept, certainty]).sort()).toEqual([...expected].sort());
  for (const { span } of facts) expect(note).toContain(span);
});

test("keeps planned therapy and susceptibility out of treatment assertions", () => {
  const note =
    "Aspirin and rituximab will be started. The sample was resistant to erythromycin, aspirin and rituximab. " +
    "The team plans to give aspirin, rituximab and erythromycin. The patient received erythromycin.";
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toEqual([
    { concept: "D004860", certainty: "present", span: "erythromycin" },
  ]);
});

test("carries contraction negation through a list and resets for an affirmative clause", () => {
  const note = "They don’t smoke or use aspirin or rituximab, but they take erythromycin.";
  expect(
    readPatientGraph("fixture", note, ref, clinicalVocabulary).facts.map(({ concept, certainty }) => [
      concept,
      certainty,
    ]),
  ).toEqual([
    ["D012907", "absent"],
    ["D003325", "absent"],
    ["D000069283", "absent"],
    ["D004860", "present"],
  ]);
});

test("retains a number with an explicit unit and handles a dual-use analyte given as therapy", () => {
  const note = "Laboratory results: glucose 82 mg/dL, bicarbonates. Medications: prescribed glucose.";
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toEqual([
    { concept: "D005947", certainty: "present", span: "glucose", value: { v: 82, unit: "mg/dL" } },
    { concept: "D005947", certainty: "present", span: "glucose" },
  ]);
});

test.each(["Glucose 180 mg/dL.", "Labs: glucose 180 mg/dL, creatinine 1.1 mg/dL."])(
  "reads a MeSH analyte measurement with or without a laboratory heading",
  (note) => {
    const actual = readPatientGraph("fixture", note, ref, clinicalVocabulary);
    expect(actual.facts).toContainEqual({
      concept: "D005947",
      certainty: "present",
      span: expect.stringMatching(/^glucose$/i),
      value: { v: 180, unit: "mg/dL" },
    });
    if (note.includes("creatinine"))
      expect(actual.facts).toContainEqual({
        concept: "D003404",
        certainty: "present",
        span: "creatinine",
        value: { v: 1.1, unit: "mg/dL" },
      });
  },
);

test("distinguishes grouped cell counts and both components of a pressure reading from malformed values", () => {
  const note = "Platelets 90,000/mm3. ANC 1,200/µL. BP 150/95 mmHg. Platelets 90,00/mm3. BP 12/13.";
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toEqual([
    { concept: "D010976", certainty: "present", span: "Platelets", value: { v: 90_000, unit: "cells/mm³" } },
    { concept: "D009504", certainty: "present", span: "ANC", value: { v: 1_200, unit: "cells/µL" } },
    { concept: "D001794", certainty: "present", span: "BP", value: { v: 150, unit: "mmHg systolic" } },
    { concept: "D001794", certainty: "present", span: "BP", value: { v: 95, unit: "mmHg diastolic" } },
  ]);
});

test("makes a dated completed procedure historical without changing an ongoing device assertion", () => {
  const note = "He underwent appendectomy in 2010 and has a pacemaker. She did not undergo cholecystectomy in 2020.";
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toEqual([
    { concept: "D001062", certainty: "past", span: "appendectomy", when: { at: "2010-01-01", agoDays: 4134 } },
    { concept: "D010138", certainty: "present", span: "pacemaker" },
    { concept: "D002793", certainty: "absent", span: "cholecystectomy", when: { at: "2020-01-01", agoDays: 482 } },
  ]);
});

test.each([
  ["She started chemotherapy 2 weeks ago.", "D004358", "present"],
  ["She started radiotherapy last week and is still receiving it.", "D011878", "present"],
  ["He is currently undergoing chemotherapy that began 3 months ago.", "D004358", "present"],
  ["She has been on hemodialysis since 2015.", "D006435", "present"],
  ["She completed radiotherapy 3 years ago.", "D011878", "past"],
  ["He had chemotherapy 3 years ago.", "D004358", "past"],
] as const)("distinguishes onset from completion in %s", (note, concept, certainty) => {
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toContainEqual(
    expect.objectContaining({ concept, certainty, when: expect.objectContaining({ at: expect.any(String) }) }),
  );
});

test("reads labelled pairs, lab introductions, and BMI without treating targets as results", () => {
  const note =
    "BP 150/95. Her blood pressure is: 130/80. BP = 113/74 mm Hg. " +
    "BMI 34. Platelet: 110,000/mm3. Fasting glucose level of 250 mg/dL. " +
    "Target glucose 180 mg/dL. BP 500/300. BP 70/90. BP 120/80 kPa. SBP 160. SBP < 180 mmHg. SBP 120/80 mmHg. Heparin was discussed.";
  const actual = readPatientGraph("fixture", note, ref, clinicalVocabulary).facts;
  expect(actual.map(({ concept, value }) => [concept, value?.v])).toEqual([
    ["D001794", 150],
    ["D001794", 95],
    ["D001794", 130],
    ["D001794", 80],
    ["D001794", 113],
    ["D001794", 74],
    ["D015992", 34],
    ["D010976", 110000],
    ["D005947", 250],
  ]);
});

test("keeps drug and device assertions distinct from historical treatment events", () => {
  const facts = readPatientGraph("fixture", "Heparin. He has a pacemaker in 2019.", ref, clinicalVocabulary).facts;
  expect(facts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ concept: "D006493", certainty: "present" }),
      expect.objectContaining({
        concept: "D010138",
        certainty: "present",
        when: expect.objectContaining({ at: "2019-01-01" }),
      }),
    ]),
  );
});

test.each([
  ["BP 50/30.", [50, 30]],
  ["BP 300/200.", [300, 200]],
  ["BP 49/30.", []],
  ["BP 301/120.", []],
  ["BP 120/29.", []],
  ["BP 250/201.", []],
  ["BP 75/75.", []],
  ["BP 100/50 unknown.", []],
  ["BP 25/15 mmHg.", [25, 15]],
] as const)("infers pressure units only for unlabelled pairs within the reader bounds in %s", (note, expected) => {
  const values = readPatientGraph("fixture", note, ref, clinicalVocabulary).facts.flatMap(({ value }) =>
    value ? [value.v] : [],
  );
  expect(values).toEqual(expected);
});

test("suppresses a frequent alias collision while preserving the preferred descriptor", () => {
  const note = "They are lying comfortably. Gestures were observed. Focal seizure disorder.";
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toEqual([
    { concept: "D005853", certainty: "present", span: "Gestures" },
    { concept: "D004828", certainty: "present", span: "Focal seizure disorder" },
  ]);
});

test.each([
  ["The patient reports anxiety.", "D001007"],
  ["Fear of heights is persistent.", "D005239"],
  ["She describes panic at night.", "D010200"],
  ["They report apathy.", "D057565"],
  ["The patient describes craving after meals.", "D066249"],
  ["Persistent thirst.", "D013894"],
  ["Hunger comes in the afternoon.", "D006815"],
  ["Crying was observed.", "D003448"],
  ["The patient reports grief.", "D006117"],
  ["Persistent bereavement.", "D001601"],
  ["Loneliness has increased.", "D008132"],
  ["He describes hoarding.", "D060845"],
])("reads a protected clinical heading from a synthetic note", (note, concept) => {
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toContainEqual(
    expect.objectContaining({ concept, certainty: "present" }),
  );
});

test.each(["his wife", "her partner", "their brother"])("keeps death of %s out of patient assertions", (relative) => {
  expect(
    readPatientGraph("fixture", `Apathy and loneliness followed the death of ${relative}.`, ref, clinicalVocabulary)
      .facts,
  ).toEqual(
    expect.arrayContaining([
      { concept: "D003643", span: "death", certainty: "family" },
      { concept: "D057565", span: "Apathy", certainty: "present" },
      { concept: "D008132", span: "loneliness", certainty: "present" },
    ]),
  );
});

test("carries the plan and medication headings across lines even with no future tense", () => {
  const note = "Plan:\nAspirin and appendectomy.\nMedications:\nErythromycin.";
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toEqual([
    { concept: "D004860", span: "Erythromycin", certainty: "present" },
  ]);
});

test("uses source acronyms and expands clinical abbreviations without losing verbatim modifiers", () => {
  const note = "Diastolic HF was documented. CVD. cvd. HF.";
  expect(readPatientGraph("fixture", note, ref, clinicalVocabulary).facts).toEqual([
    { concept: "D054144", certainty: "present", span: "Diastolic HF" },
    { concept: "D002318", certainty: "present", span: "CVD" },
    { concept: "D006333", certainty: "present", span: "HF" },
  ]);
});

test("reads historical procedures and current medications across line-separated lists", () => {
  const note =
    "Surgical history:\nAppendectomy; pacemaker.\nCholecystectomy.\nHome medications:\nAspirin, rituximab; erythromycin.";
  expect(
    readPatientGraph("fixture", note, ref, clinicalVocabulary).facts.map(({ concept, certainty }) => [
      concept,
      certainty,
    ]),
  ).toEqual([
    ["D001062", "past"],
    ["D010138", "past"],
    ["D002793", "past"],
    ["D003325", "present"],
    ["D000069283", "present"],
    ["D004860", "present"],
  ]);
});
