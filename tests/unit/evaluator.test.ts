import { expect, test } from "vitest";
import { createDeterministicCompiler } from "../../src/core/compiler/deterministic.js";
import { parseRuleValue } from "../../src/core/compiler/patterns.js";
import { buildMeshGraph } from "../../src/core/mesh.js";
import { readPatientGraph } from "../../src/core/patient.js";
import type { Atom, CompiledRule, Expr, Fact, PatientGraph, Tri } from "../../src/core/contracts.js";
import { evaluateTrial, type AtomCandidate } from "../../src/core/evaluator/evaluate.js";
import { kleeneAnd, kleeneNot, kleeneOr } from "../../src/core/evaluator/kleene.js";
import { convertRuleValue } from "../../src/core/units.js";

const truth = ["true", "false", "unknown"] as const;
const and = [
  ["true", "false", "unknown"],
  ["false", "false", "false"],
  ["unknown", "false", "unknown"],
];
const or = [
  ["true", "true", "true"],
  ["true", "false", "unknown"],
  ["true", "unknown", "unknown"],
];
test("uses strong Kleene truth tables for all input pairs and negations", () => {
  expect(truth.map(kleeneNot)).toEqual(["false", "true", "unknown"]);
  for (const [i, left] of truth.entries()) {
    for (const [j, right] of truth.entries()) {
      expect(kleeneAnd(left, right)).toBe(and[i][j]);
      expect(kleeneOr(left, right)).toBe(or[i][j]);
    }
  }
});

const patient: PatientGraph = { id: "fixture", age: 25, sex: "female", refDate: "2021-04-27", facts: [] };
const trial = "NCT00000001";
const mi: Atom = { kind: "condition", concept: "MI", span: "Myocardial infarction" };
const stent: Atom = { kind: "procedure", concept: "stent", span: "Stented" };
const attack: Fact = { concept: "MI", certainty: "present", span: "Myocardial infarction" };
const leaf = (atom: Atom): Expr => ({ op: "ATOM", atom });
const compiled = (root: Expr, kind: "inc" | "exc" = "inc", index = 1): CompiledRule => ({
  root,
  kind,
  trial,
  id: `${trial}#${index}`,
  text: "Synthetic registry rule",
  compiler: "deterministic",
  provenance: { validator: "pass" },
});
const linked =
  (facts: readonly Fact[]): ((rule: CompiledRule, atom: Atom) => AtomCandidate[]) =>
  (_, atom) =>
    facts.filter(({ concept }) => concept === atom.concept).map((fact) => ({ fact, path: [fact.concept] }));
const atomic = (atom: Atom, facts: readonly Fact[], context = patient) =>
  evaluateTrial(trial, [compiled(leaf(atom))], context, linked(facts)).rules[0];

test.each([
  ["Any T4 or M1 tumour", "tumour", "T4 tumour"],
  ["Bilateral invasive breast cancer", "breast cancer", "bilateral invasive breast cancer"],
  ["HER2-positive breast cancer", "breast cancer", "HER2 positive breast cancer"],
  ["HER-2 positive breast cancer", "breast cancer", "HER2 positive breast cancer"],
  ["Class III/IV heart disease", "heart disease", "class IV heart disease"],
  ["Class II/III/IV heart disease", "heart disease", "class IV heart disease"],
  ["Central nervous system metastases", "metastases", "CNS metastases"],
  ["Cancer in the same breast", "Cancer", "Cancer in the same breast"],
  ["New York Heart Association class III or IV heart disease", "heart disease", "class IV heart disease"],
] as const)("requires scoped evidence for %s", (text, name, affirmative) => {
  const mesh = buildMeshGraph([{ ui: "D999900", name, entries: [name], trees: ["C01"] }]);
  const rules = createDeterministicCompiler(mesh)({ id: trial, criteria: [{ text, kind: "exc" }] });
  const fact = { ...attack, concept: "D999900", span: name };
  const check = (span: string) => evaluateTrial(trial, rules, patient, linked([{ ...fact, span }]));
  expect(check(name).rules[0].value).toBe("unknown");
  expect(check(affirmative).state).toBe("ruled_out");
  expect(check("No " + affirmative + "; " + name).rules[0].value).toBe("unknown");
});

const labMesh = buildMeshGraph([]);
const compileLabs = createDeterministicCompiler(labMesh);

test.each([
  ["Pregnant breast-feeding premenopausal.", "Pregnancy", "absent"],
  ["Prior systemic therapy for breast cancer.", "Breast cancer", "present"],
  ["Relapse within six months after completion of chemotherapy.", "Relapse", "present"],
  ["Prior therapy with agent A, agent B or agent C for malignancy.", "Malignancy", "present"],
  ["Eligible for mastectomy.", "Mastectomy", "present"],
  ["Only bone metastases without other measurable disease.", "Metastases", "present"],
  ["Metastases with clinical symptoms.", "Metastases", "present"],
] as const)("does not decide unrepresented source scope in %s", (text, name, certainty) => {
  const concept = "D999900";
  const mesh = buildMeshGraph([{ ui: concept, name, entries: [name, "Pregnant"], trees: ["C01"] }]);
  const rules = createDeterministicCompiler(mesh)({ id: trial, criteria: [{ text, kind: "exc" }] });
  const candidates = linked([{ concept, span: name, certainty }]);
  expect(evaluateTrial(trial, rules, patient, candidates).rules[0].value).toBe("unknown");
  expect(evaluateTrial(trial, rules, patient, candidates, { unknownAsTrue: true }).state).toBe("needs_checking");
});

test.each([
  ["BMI 22 kg/m2.", "BMI > 40", "false"],
  ["BP 120/80 mmHg.", "Systolic blood pressure > 180", "unknown"],
  ["BP 120/80 mmHg.", "Blood pressure > 180/110 mmHg", "unknown"],
  ["Hemoglobin 14 g/dL.", "Hemoglobin < 9", "unknown"],
  ["Platelets 250,000/mm3.", "Platelet count < 50,000", "unknown"],
  ["Creatinine 0.8 mg/dL.", "Serum creatinine greater than 2.5", "unknown"],
  ["HbA1c 5.4%.", "HbA1c above 10%", "false"],
  ["Hemoglobin 14 g/dL.", "Hemoglobin below 9 g/dL", "false"],
  ["Hemoglobin 14 g/dL.", "Hemoglobin higher than 9 g/dL", "true"],
] as const)("evaluates %s against %s using the threshold or explicit uncertainty", (note, text, expected) => {
  const record = readPatientGraph(patient.id, note, patient.refDate, labMesh);
  expect(record.facts.some(({ value }) => value !== undefined)).toBe(true);
  for (const kind of ["inc", "exc"] as const) {
    const rules = compileLabs({ id: trial, criteria: [{ kind, text }] });
    const verdict = evaluateTrial(trial, rules, record, linked(record.facts));
    const state =
      expected === "unknown"
        ? "needs_checking"
        : kind === "inc"
          ? expected === "true"
            ? "eligible"
            : "needs_checking"
          : expected === "true"
            ? "ruled_out"
            : "eligible";
    expect(verdict).toMatchObject({ state, rules: [{ value: expected }] });
    if (expected === "unknown") expect(verdict.rules[0].proof.reason).toContain("numeric limit");
  }
});

test("an unparsed numeric limit on an observation cannot be satisfied by presence", () => {
  expect(atomic({ ...mi, kind: "observation", span: "MI more than 3 times" }, [attack]).value).toBe("unknown");
  expect(atomic({ ...mi, span: "MI during stage 2" }, [attack]).value).toBe("true");
});

test("a past infarction outside the window makes an exception rule false with a grounded proof", () => {
  const windowed: Atom = { ...mi, qualifier: ["within"], window: { within: { n: 6, unit: "month" } } };
  const rule = compiled({ op: "EXCEPT", main: leaf(windowed), unless: leaf(stent) }, "exc");
  const history: Fact = { ...attack, certainty: "past", when: { at: "2019-04-27" } };
  const result = evaluateTrial(trial, [rule], patient, linked([history]));
  expect(result).toMatchObject({
    state: "eligible",
    rules: [{ value: "false", proof: { atom: windowed, path: ["MI"], reason: expect.stringContaining("outside") } }],
  });
  expect(atomic(windowed, [attack]).value).toBe("unknown");
  expect(atomic(windowed, [{ ...attack, when: { agoDays: -1 } }]).value).toBe("unknown");
  expect(atomic(windowed, [history, { ...attack, when: { agoDays: 3 } }]).value).toBe("true");
});

test("uses calendar shifts for elapsed windows and accepts equality at the threshold", () => {
  const rule: Atom = { ...mi, window: { since: { n: 1, unit: "month" } } };
  const record: Fact = { ...attack, when: { at: "2021-01-31" } };
  expect(atomic(rule, [record], { ...patient, refDate: "2021-02-28" }).value).toBe("true");
  expect(atomic(rule, [record], { ...patient, refDate: "2021-02-27" }).value).toBe("false");
});

test.each<[Fact["certainty"], Tri]>([
  ["present", "true"],
  ["past", "true"],
  ["possible", "unknown"],
  ["family", "unknown"],
  ["absent", "false"],
])("evaluates a documented %s fact conservatively", (certainty, expected) =>
  expect(atomic(mi, [{ ...attack, certainty }]).value).toBe(expected),
);

test("parent evidence is grounded without interpreting a denied child as a denied parent", () => {
  const rule = compiled(leaf({ ...mi, concept: "cardiac" }));
  const path = ["Myocardial infarction", "Cardiac disease"];
  for (const certainty of ["present", "absent"] as const) {
    const verdict = evaluateTrial(trial, [rule], patient, () => [{ fact: { ...attack, certainty }, path }]);
    expect(verdict.rules[0].proof.path).toEqual(path);
    expect(verdict.rules[0].value).toBe(certainty === "absent" ? "unknown" : "true");
  }
  expect(atomic(mi, [attack, { ...attack, certainty: "absent" }]).value).toBe("unknown");
  const active = { ...mi, qualifier: ["uncontrolled"] };
  expect(atomic(active, [attack]).value).toBe("unknown");
  expect(atomic(active, [{ ...attack, span: "Uncontrolled cardiac condition" }]).value).toBe("true");
  expect(atomic(mi, [{ ...attack, certainty: "past", span: "Condition resolved" }]).value).toBe("unknown");
});

test("applies NOT and EXCEPT while leaving proofs tied to the underlying atom", () => {
  const hasStent: Fact = { concept: "stent", span: "Stent", certainty: "present" };
  const noStent: Fact = { ...hasStent, certainty: "absent" };
  const root: Expr = { op: "EXCEPT", main: leaf(mi), unless: leaf(stent) };
  for (const [facts, expected] of [
    [[attack], "unknown"],
    [[attack, hasStent], "false"],
    [[attack, noStent], "true"],
  ] as const) {
    expect(evaluateTrial(trial, [compiled(root)], patient, linked(facts)).rules[0].value).toBe(expected);
  }
  const inverted = evaluateTrial(trial, [compiled({ op: "NOT", arg: leaf(mi) })], patient, linked([attack]));
  expect(inverted.rules[0]).toMatchObject({ value: "false", proof: { atom: mi, value: "true" } });
});

test("enforces age, sex and measurement limits including missing data and dimensional incompatibility", () => {
  const age: Atom = { kind: "age", span: "Age above 240 months", value: { cmp: ">", v: 240, unit: "month" } };
  const sex: Atom = { kind: "sex", span: "Female participants" };
  expect(atomic(age, []).value).toBe("true");
  expect(atomic(age, [], { ...patient, age: undefined }).value).toBe("unknown");
  expect(atomic({ ...age, value: undefined }, []).value).toBe("unknown");
  expect(atomic(sex, []).value).toBe("true");
  expect(atomic(sex, [], { ...patient, sex: "male" }).value).toBe("false");
  expect(atomic({ ...sex, span: "male or female" }, []).value).toBe("unknown");
  expect(atomic(sex, [], { ...patient, sex: undefined }).value).toBe("unknown");
  const lab: Atom = {
    kind: "measurement",
    concept: "lab",
    span: "Lab",
    value: { cmp: "between", v: 1, v2: 2, unit: "mg/dL" },
  };
  const measured: Fact = { ...attack, concept: "lab", span: "Laboratory measurement", value: { v: 15, unit: "mg/L" } };
  expect(atomic(lab, [measured]).value).toBe("true");
  expect(atomic(lab, [{ ...measured, value: { v: 30, unit: "mg/L" } }]).value).toBe("false");
  expect(atomic(lab, [{ ...measured, value: undefined }]).value).toBe("unknown");
  expect(atomic(lab, [{ ...measured, value: { v: 15, unit: "unspecified" } }]).value).toBe("unknown");
  expect(atomic({ ...lab, value: { cmp: "between", v: 1, unit: "mg/dL" } }, [measured]).value).toBe("unknown");
  expect(convertRuleValue(1, "mmol/L", "mg/L")).toBeUndefined();
  expect(convertRuleValue(1, "ms", "%")).toBeUndefined();
  expect(convertRuleValue(1, "10^9/L", "cells/mm³")).toBe(1000);
  expect(convertRuleValue(Number.POSITIVE_INFINITY, "mg/dL", "mg/dL")).toBeUndefined();
  expect(convertRuleValue(Number.MAX_VALUE, "g/dL", "mg/L")).toBeUndefined();
});

test("compares only the relevant component of a paired blood pressure measurement", () => {
  const pressure = "D001794";
  const measurements: Fact[] = [
    { concept: pressure, certainty: "present", span: "BP", value: { v: 150, unit: "mmHg systolic" } },
    { concept: pressure, certainty: "present", span: "BP", value: { v: 95, unit: "mmHg diastolic" } },
  ];
  const evaluate = (span: string) =>
    atomic({ kind: "measurement", concept: pressure, span, value: parseRuleValue(span) }, measurements).value;
  expect(evaluate("SBP < 140 mmHg")).toBe("false");
  expect(evaluate("Diastolic blood pressure < 100 mmHg")).toBe("true");
  expect(evaluate("Blood pressure < 140 mmHg")).toBe("unknown");
});

test.each([
  ["<", [true, false, false]],
  ["<=", [true, true, false]],
  [">", [false, false, true]],
  [">=", [false, true, true]],
  ["=", [false, true, false]],
  ["between", [false, true, true, true, false]],
] as const)("evaluates every %s boundary with native and converted evidence", (cmp, expected) => {
  const rule: Atom = {
    kind: "measurement",
    concept: "assay",
    span: "Synthetic threshold",
    value: { cmp, v: 10, ...(cmp === "between" ? { v2: 12 } : {}), unit: "mg/dL" },
  };
  const values = cmp === "between" ? [9, 10, 11, 12, 13] : [9, 10, 11];
  for (const [index, value] of values.entries()) {
    for (const [v, unit] of [
      [value, "mg/dL"],
      [value * 10, "mg/L"],
    ] as const) {
      const fact: Fact = {
        concept: "assay",
        certainty: "present",
        span: "Synthetic measured value",
        value: { v, unit },
      };
      expect(atomic(rule, [fact]).value).toBe(expected[index] ? "true" : "false");
    }
  }
  const incompatible: Fact = {
    concept: "assay",
    certainty: "present",
    span: "Synthetic incompatible unit",
    value: { v: 10, unit: "mmol/L" },
  };
  expect(atomic(rule, [incompatible]).value).toBe("unknown");
});

test("an unrelated fact cannot affect any rule or verdict across generated inputs", () => {
  const andRule = compiled({ op: "AND", args: [leaf(mi), leaf(stent)] });
  const orRule = compiled({ op: "OR", args: [leaf(mi), leaf(stent)] }, "exc", 2);
  for (const certainty of ["present", "absent", "possible", "past", "family"] as const) {
    const facts = [{ ...attack, certainty }];
    for (const rules of [[andRule], [orRule], [andRule, orRule]]) {
      const expected = evaluateTrial(trial, rules, patient, linked(facts));
      expect(evaluateTrial(trial, rules, patient, linked([...facts, { ...attack, concept: "unrelated" }]))).toEqual(
        expected,
      );
    }
  }
  expect(evaluateTrial(trial, [orRule], patient, linked([attack])).state).toBe("ruled_out");
  expect(evaluateTrial(trial, [], patient, linked([])).state).toBe("needs_checking");
  expect(() => evaluateTrial(trial, [{ ...orRule, trial: "NCT00000002" }], patient, linked([]))).toThrow(
    "different trial",
  );
});
