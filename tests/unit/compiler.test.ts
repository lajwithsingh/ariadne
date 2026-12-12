import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { createDeterministicCompiler, expressionAtoms } from "../../src/core/compiler/deterministic.js";
import { findMeasurement, parseRuleValue } from "../../src/core/compiler/patterns.js";
import { compiledRuleSchema, patientGraphSchema, schemaVersion } from "../../src/core/contracts.js";
import { singleSexRequirement } from "../../src/core/demographics.js";
import { buildMeshGraph, parseAsciiMesh } from "../../src/core/mesh.js";
import { parseEligibilityTextblock, parseTrialXml, splitCriteria } from "../../src/core/trials.js";

const fixtures = join(import.meta.dirname, "../fixtures");
const mesh = buildMeshGraph(
  parseAsciiMesh(`${readFileSync(join(fixtures, "mesh-mini.bin"), "latin1")}
*NEWRECORD
MH = Stents
UI = D015607
MN = E07.695.750
*NEWRECORD
MH = Fever
UI = D005334
MN = C23.888
*NEWRECORD
MH = Hashimoto Disease
UI = D050031
MN = C19.874.871.102.500
*NEWRECORD
MH = Head and Neck Neoplasms
ENTRY = Head and Neck Cancer
UI = D006258
MN = C04.588.443
*NEWRECORD
MH = Heart
UI = D006321
MN = A07.541
*NEWRECORD
MH = Synthetic Therapeutic Agent
UI = D999980
MN = D27.505.954
*NEWRECORD
RECTYPE = C
NM = Synthetic Ingredient
UI = C999981
ST = T121
`),
);
const compile = createDeterministicCompiler(mesh);
const trial = parseTrialXml(readFileSync(join(fixtures, "NCT00000001.xml"), "utf8"));
if (!trial) throw new Error("Missing compiler trial fixture");
const rule = (text: string) => compile({ ...trial, criteria: [{ kind: "inc", text }] })[0];

test("compact eligibility uses the registry XML text handling", () => {
  const block = "Exclusion Criteria:&#xD;\r\n - creatinine &gt; 1.5 mg/dL";
  const normalized = parseEligibilityTextblock(block);
  expect(normalized).toBe("Exclusion Criteria:\n - creatinine > 1.5 mg/dL");
  expect(splitCriteria(normalized)).toEqual([{ kind: "exc", text: "creatinine > 1.5 mg/dL" }]);
});

describe("deterministic compiler", () => {
  test.each([
    "No",
    "No  evidence  of",
    "No signs of",
    "No history of",
    "Without",
    "Absence of",
    "Negative for",
    "Has  never been diagnosed with",
    "Have never diagnosed with",
    "Never diagnosed with",
    "Never  been  diagnosed  with",
    "Not",
    "Must not have",
    "Must not   have",
    "Should not be",
    "Is not",
    "Are not",
  ])("keeps the scope of the %s negation", (prefix) => {
    const [{ atom, negated }] = [...expressionAtoms(rule(prefix + "  diabetes mellitus").root)];
    expect({ concept: atom.concept, span: atom.span, negated }).toEqual({
      concept: "D003920",
      span: "diabetes mellitus",
      negated: true,
    });
  });

  test("does not read a numeric upper limit as a negation cue", () => {
    const [{ atom, negated }] = [...expressionAtoms(rule("No more than 3 months").root)];
    expect(atom.value).toEqual({ cmp: "<=", v: 3, unit: "month" });
    expect(negated).toBe(false);
  });

  test("anchors inline denial to the original clause", () => {
    const text = "There is no history of diabetes mellitus";
    const [{ atom, negated }] = [...expressionAtoms(rule(text).root)];
    expect({ span: atom.span, concept: atom.concept, negated }).toEqual({
      span: text,
      concept: "D003920",
      negated: true,
    });
  });

  test("can locate the earliest named measure while retaining its specific blood-pressure axis", () => {
    const text = "Systolic blood pressure 145 mmHg, creatinine 1.4 mg/dL";
    expect(findMeasurement(text, true)).toMatchObject({
      mention: "Systolic blood pressure",
      concept: "D001794",
      unit: "mmHg systolic",
    });
    expect(findMeasurement(text)).toMatchObject({ mention: "creatinine", concept: "D003404" });
  });

  test.each([
    ["male", "male"],
    ["FEMALE", "female"],
    ["biological sex:   Female.", "female"],
    ["Gender=male participants", "male"],
    ["  female patient  ", "female"],
    ["sex female", "female"],
    ["biological gender male participant", "male"],
    ["only female gender", undefined],
    ["women", undefined],
    ["female or male patients", undefined],
  ] as const)("recognizes the single-sex requirement %s", (text, expected) => {
    expect(singleSexRequirement(text)).toBe(expected);
  });
  test.each([
    ["or", "OR"],
    ["and", "AND"],
    ["and/or", "OR"],
  ] as const)("compiles every exact concept in a list joined by %s", (joiner, op) => {
    const text = `Diabetes mellitus, myocardial infarction, ${joiner} breast cancer.`;
    const compiled = rule(text);
    expect(compiled.root.op).toBe(op);
    expect([...expressionAtoms(compiled.root)].map(({ atom }) => atom.concept)).toEqual([
      "D003920",
      "D009203",
      "D001943",
    ]);
  });

  test.each([
    ["HbA1c 8% or lower", "<=", 8, "%"],
    ["BMI 25 or higher", ">=", 25, "kg/m²"],
    ["Platelet count =< 90,000/mm3", "<=", 90_000, "cells/mm³"],
    ["Hemoglobin => 9 g/dL", ">=", 9, "g/dL"],
  ])("preserves numerical operators in %s", (text, cmp, v, unit) => {
    const [{ atom }] = [...expressionAtoms(rule(text).root)];
    expect(atom.value).toEqual({ cmp, v, unit });
  });
  test.each(["above", "over", "more than", "higher than", "below", "under", "lower than"])(
    "reads %s as a numerical comparator",
    (word) => {
      const cmp = ["above", "over", "more than", "higher than"].includes(word) ? ">" : "<";
      expect(parseRuleValue(`BMI ${word} 25`)).toEqual({ cmp, v: 25, unit: "kg/m²" });
    },
  );

  test("keeps look-alike time phrases and ordinal lists out of scalar values", () => {
    expect(parseRuleValue("BMI over the past 6 months")).toBeUndefined();
    expect(parseRuleValue("BMI under 2 weeks ago")).toBeUndefined();
    expect(parseRuleValue("ECOG 0.5.2")).toBeUndefined();
    expect([...expressionAtoms(rule("ECOG 0, 1, or 2").root)].every(({ atom }) => !atom.value)).toBe(true);
  });
  test("preserves connectors within matched concept names and splits between names", () => {
    const { root } = rule("Head and neck cancer or diabetes mellitus");
    expect(root).toMatchObject({
      op: "OR",
      args: [
        { op: "ATOM", atom: { concept: "D006258", span: "Head and neck cancer" } },
        { op: "ATOM", atom: { concept: "D003920" } },
      ],
    });
  });
  test.each([
    ["febrile", "D005334"],
    ["Hashimoto’s thyroiditis", "D050031"],
    ["already stented", "D015607"],
  ])("resolves the shared MeSH vocabulary form %s", (text, concept) => {
    expect([...expressionAtoms(rule(text).root)][0].atom.concept).toBe(concept);
  });
  test("keeps source words, stable criterion IDs and trial section polarity", () => {
    const criteria = splitCriteria("Inclusion Criteria:\n- Diabetes mellitus\nExclusion Criteria:\n- Heart attack");
    const rules = compile({ ...trial, criteria });
    expect(rules.map(({ id, kind, text }) => ({ id, kind, text }))).toEqual([
      { id: `${trial.id}#1`, kind: "inc", text: "Diabetes mellitus" },
      { id: `${trial.id}#2`, kind: "exc", text: "Heart attack" },
    ]);
    expect(rules[1].root).toEqual({
      op: "ATOM",
      atom: { kind: "condition", concept: "D009203", span: "Heart attack" },
    });
  });

  test("applies AND before OR and treats semicolons as AND", () => {
    const { root } = rule("Asthma or heart attack and diabetes mellitus; pancreatic cancer");
    expect(root).toMatchObject({
      op: "OR",
      args: [{ op: "ATOM" }, { op: "AND", args: [{ op: "ATOM" }, { op: "ATOM" }, { op: "ATOM" }] }],
    });
  });

  test("preserves explicitly grouped Boolean phrases", () => {
    const { root } = rule("(Asthma or heart attack) and diabetes mellitus");
    expect(root).toMatchObject({ op: "AND", args: [{ op: "OR" }, { op: "ATOM" }] });
  });

  test.each([
    ["Breast cancer and/or heart attack", "OR", ["Breast cancer", "heart attack"]],
    ["Heart attack and (Diabetes mellitus)", "AND", ["Heart attack", "Diabetes mellitus"]],
    ["(Heart attack) or (Diabetes mellitus)", "OR", ["Heart attack", "Diabetes mellitus"]],
    ["((Heart attack or diabetes mellitus))", "OR", ["Heart attack", "diabetes mellitus"]],
    ["(Heart attack or diabetes mellitus", "ATOM", ["(Heart attack or diabetes mellitus"]],
    ["Heart attack or diabetes mellitus)", "OR", ["Heart attack", "diabetes mellitus)"]],
    ["Diabetes mellitus or", "ATOM", ["Diabetes mellitus or"]],
    ["and diabetes mellitus", "ATOM", ["and diabetes mellitus"]],
    [
      "Heart attack, diabetes mellitus,and breast cancer!",
      "AND",
      ["Heart attack", "diabetes mellitus", "breast cancer!"],
    ],
    [
      "Heart attack, diabetes mellitus,   or  breast cancer",
      "OR",
      ["Heart attack", "diabetes mellitus", "breast cancer"],
    ],
    [
      "Heart attack, active diabetes mellitus, or breast cancer",
      "OR",
      ["Heart attack, active diabetes mellitus,", "breast cancer"],
    ],
    [
      "Heart attack, diabetes mellitus poorly controlled, or breast cancer",
      "OR",
      ["Heart attack, diabetes mellitus poorly controlled,", "breast cancer"],
    ],
    [
      "Heart attack, diabetes mellitus, or breast cancer; stented",
      "OR",
      ["Heart attack, diabetes mellitus,", "breast cancer", "stented"],
    ],
  ] as const)("preserves the source clauses in %s", (text, op, spans) => {
    const { root } = rule(text);
    expect(root.op).toBe(op);
    expect([...expressionAtoms(root)].map(({ atom }) => atom.span)).toEqual(spans);
  });

  test.each([
    ["Heart", "observation", "D006321"],
    ["Heart with diabetes mellitus", "condition", "D003920"],
    ["Synthetic therapeutic agent", "drug", "D999980"],
    ["Synthetic ingredient", "drug", "C999981"],
    ["stented", "procedure", "D015607"],
    ["Aged 18-64 years", "age", undefined],
    ["age >= 18 years", "age", undefined],
    ["age > 70 kg/m²", "measurement", undefined],
    ["QTc > 410 ms", "measurement", undefined],
    ["  a local administrative clearance  ", "observation", undefined],
  ] as const)("classifies the clinical evidence in %s", (text, kind, concept) => {
    const [{ atom }] = [...expressionAtoms(rule(text).root)];
    expect(atom).toMatchObject({ kind, span: text.trim() });
    expect(atom.concept).toBe(concept);
  });

  test.each([
    ["Age between 30 and 50 years", "between", 30, 50, "year"],
    ["creatinine < 1.5 mg/dL and 2 years of follow-up", "<", 1.5, undefined, "mg/dL"],
    ["ECOG 0  or  1", "between", 0, 1, "ECOG"],
    ["ECOG 2  or    MORE", ">=", 2, undefined, "ECOG"],
    ["ECOG 1 or fewer", "<=", 1, undefined, "ECOG"],
    ["LVEF > 50%", ">", 50, undefined, "%"],
  ] as const)("retains the supported comparison in %s", (text, cmp, v, v2, unit) => {
    const [{ atom }] = [...expressionAtoms(rule(text).root)];
    expect(atom.value).toEqual({ cmp, v, ...(v2 !== undefined && { v2 }), unit });
  });

  test("keeps a shared negation outside an OR and limits inner negation to its clause", () => {
    expect(rule("No heart attack or diabetes mellitus").root).toMatchObject({ op: "NOT", arg: { op: "OR" } });
    expect(rule("Diabetes mellitus and no heart attack").root).toMatchObject({
      op: "AND",
      args: [{ op: "ATOM" }, { op: "NOT" }],
    });
  });

  test.each(["unless", "except if", "except   for", "except", "other than"])(
    "represents %s as an exception",
    (marker) => {
      const { root } = rule(`Heart attack within 6 months ${marker} stented`);
      expect(root).toMatchObject({
        op: "EXCEPT",
        main: { op: "ATOM", atom: { window: { within: { n: 6, unit: "month" } } } },
        unless: { op: "ATOM", atom: { kind: "procedure", concept: "D015607", span: "stented" } },
      });
    },
  );

  test("preserves the positive exception to a negated inclusion", () => {
    expect(rule("No heart attack in the past 12 weeks unless stented").root).toMatchObject({
      op: "NOT",
      arg: { op: "EXCEPT", main: { atom: { window: { within: { n: 12, unit: "week" } } } } },
    });
  });

  test.each([
    ["creatinine > 1.5 mg/dL", { cmp: ">", v: 1.5, unit: "mg/dL" }, "D003404"],
    ["ECOG 0-1", { cmp: "between", v: 0, v2: 1, unit: "ECOG" }, undefined],
    ["ECOG 0 or 1", { cmp: "between", v: 0, v2: 1, unit: "ECOG" }, undefined],
    ["LVEF < 50%", { cmp: "<", v: 50, unit: "%" }, "D013318"],
    ["LVEF no less than 50%", { cmp: ">=", v: 50, unit: "%" }, "D013318"],
    ["LVEF greater than or equal to 50%", { cmp: ">=", v: 50, unit: "%" }, "D013318"],
  ])("compiles a supported measurement %s", (text, value, concept) => {
    const { root } = rule(text);
    expect(root).toMatchObject({ op: "ATOM", atom: { kind: "measurement", value } });
    expect([...expressionAtoms(root)][0].atom.concept).toBe(concept);
  });

  test("keeps qualifiers and minimum elapsed time on the fact they qualify", () => {
    const { root } = rule("At least four weeks since active heart disease");
    expect(root).toMatchObject({
      op: "ATOM",
      atom: { qualifier: ["active"], window: { since: { n: 4, unit: "week" } } },
    });
  });

  test("does not invent a comparison for an unknown physical unit", () => {
    const atoms = [...expressionAtoms(rule("creatinine > 2 units").root)];
    expect(atoms[0].atom.value).toBeUndefined();
  });

  test.each([
    ["total bilirubin <= 1.5 × ULN", "D001663", "<=", 1.5, "× ULN"],
    ["ALT < 3 x ULN", "D000410", "<", 3, "× ULN"],
    ["AST < 90 U/L", "D001219", "<", 90, "U/L"],
    ["platelets >= 100 × 10⁹/L", "D010976", ">=", 100, "10^9/L"],
    ["ANC >= 1500 cells/mm³", "D009504", ">=", 1500, "cells/mm³"],
    ["hemoglobin >= 9 g/dL", "D006454", ">=", 9, "g/dL"],
    ["eGFR > 60 mL/min/1.73 m²", "D005919", ">", 60, "mL/min/1.73 m²"],
    ["CrCl >= 30 mL/min", undefined, ">=", 30, "mL/min"],
    ["BMI < 35 kg/m²", "D015992", "<", 35, "kg/m²"],
    ["Blood pressure < 130 mm Hg", "D001794", "<", 130, "mmHg"],
    ["Systolic blood pressure < 130 mm Hg", "D001794", "<", 130, "mmHg systolic"],
    ["DBP <= 85 mmHg", "D001794", "<=", 85, "mmHg diastolic"],
    ["QTc < 470 msec", undefined, "<", 470, "ms"],
  ])("recognizes common quantitative eligibility limits in %s", (text, concept, cmp, v, unit) => {
    const [{ atom }] = [...expressionAtoms(rule(text).root)];
    expect(atom.kind).toBe("measurement");
    expect(atom.concept).toBe(concept);
    expect(atom.value).toEqual({ cmp, v, unit });
  });

  test("keeps all leaf spans verbatim across combinations of signs, connectors and grouping", () => {
    const fragments = ["heart attack", "ECOG 0 or 1", "  creatinine > 1.5 mg/dL  ", "at least 4 weeks since surgery"];
    for (const first of fragments)
      for (const last of fragments)
        for (const separator of [" and ", "; ", " or ", " unless "]) {
          const text = `No (${first}${separator}${last})`;
          const compiled = rule(text);
          expect(compiledRuleSchema.safeParse(compiled).success).toBe(true);
          for (const { atom } of expressionAtoms(compiled.root)) expect(text).toContain(atom.span);
        }
  });
});

test("decodes legacy numeric line endings and keeps section words inside a criterion", () => {
  const parsed =
    parseTrialXml(`<clinical_study><id_info><nct_id>NCT00000001</nct_id></id_info><eligibility><criteria><textblock>Inclusion Criteria:&#xD;
  - Subject meets general inclusion criteria.&#xD;
  Exclusion Criteria:&#13;
  - History of asthma.</textblock></criteria></eligibility></clinical_study>`);
  expect(parsed?.criteria).toEqual([
    { kind: "inc", text: "Subject meets general inclusion criteria." },
    { kind: "exc", text: "History of asthma." },
  ]);
});

test("version 1 patient data requires a valid explicit reference date", () => {
  expect(schemaVersion).toBe(1);
  const patient = { id: "fixture", facts: [] };
  expect(patientGraphSchema.safeParse(patient).success).toBe(false);
  expect(patientGraphSchema.safeParse({ ...patient, refDate: "2021-02-31" }).success).toBe(false);
  expect(patientGraphSchema.safeParse({ ...patient, refDate: "2021-02-28" }).success).toBe(true);
});
