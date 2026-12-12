import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parseChiaDocument, projectCompiledRule } from "../../src/bench/chia.js";
import { readCompileCache, writeCompileCache } from "../../src/bench/compile-cache.js";
import { createDeterministicCompiler } from "../../src/core/compiler/deterministic.js";
import type { Atom } from "../../src/core/contracts.js";
import { validateModelRule } from "../../src/core/compiler/validator.js";
import { buildMeshGraph, parseAsciiMesh } from "../../src/core/mesh.js";

const mesh = buildMeshGraph(
  parseAsciiMesh(`*NEWRECORD
MH = Asthma
UI = D001249
MN = C08.127
*NEWRECORD
MH = Diabetes Mellitus
UI = D003920
MN = C18.452.394.750
`),
);
const compile = createDeterministicCompiler(mesh);
const baseline = compile({ id: "NCT00000001", criteria: [{ kind: "inc", text: "creatinine > 1.5 mg/dL" }] })[0];
const concepts = new Set(["D003404"]);
const identity = { model: "fixture", promptHash: "a".repeat(64) };

function mockCompletion() {
  const completion = structuredClone({
    ...baseline,
    compiler: "model" as const,
    provenance: { ...identity, validator: "pass" as const },
  });
  if (completion.root.op !== "ATOM") throw new Error("Expected a single source-grounded atom");
  return { completion, atom: completion.root.atom };
}

test("validator retains grounded spans, IDs and comparisons", () => {
  const { completion } = mockCompletion();
  expect(validateModelRule(completion, baseline, concepts)).toMatchObject({
    accepted: true,
    rule: { compiler: "model", provenance: { validator: "pass" } },
  });
});

test("validator rejects a model leaf that drops the asthma exclusion's qualifying evidence", () => {
  const [source] = compile({ id: baseline.trial, criteria: [{ kind: "exc", text: "Severe asthma" }] });
  const atom = { kind: "condition", span: "asthma", concept: "D001249" };
  const candidate = { ...source, compiler: "model", root: { op: "ATOM", atom } };
  const known = new Set([atom.concept]);
  expect(validateModelRule(candidate, source, known)).toMatchObject({ accepted: false, reason: "qualifier" });
  atom.span = source.text;
  expect(validateModelRule(candidate, source, known)).toMatchObject({
    accepted: true,
    rule: { root: { atom: { qualifier: ["severe"] } } },
  });
});

test("validator rejects changing concepts, omitting leaves or changing Boolean scope", () => {
  const [source] = compile({
    id: baseline.trial,
    criteria: [{ kind: "exc", text: "Severe asthma or diabetes mellitus" }],
  });
  if (source.root.op !== "OR") throw new Error("Fixture must compile both alternatives");
  const [first, last] = source.root.args;
  if (first.op !== "ATOM") throw new Error("Fixture must have an atomic qualifier");
  const known = new Set(["D001249", "D003920"]);
  const candidate = (root: typeof baseline.root) => ({ ...source, compiler: "model", root });
  for (const root of [
    first,
    { op: "AND" as const, args: [first, last] },
    { ...source.root, args: [{ ...first, atom: { ...first.atom, concept: "D003920" } }, last] },
    { ...source.root, args: [{ ...first, atom: { ...first.atom, span: "asthma", qualifier: ["severe"] } }, last] },
  ])
    expect(validateModelRule(candidate(root), source, known, known)).toMatchObject({
      accepted: false,
      reason: "qualifier",
    });
  expect(validateModelRule(candidate({ ...source.root, args: [last, first] }), source, known, known).accepted).toBe(
    true,
  );
});

test("validator accepts a preserved unknown and rejects a definitive rewrite of ambiguous therapy", () => {
  const [source] = compile({
    id: baseline.trial,
    criteria: [{ kind: "exc", text: "Prior therapy for asthma" }],
  });
  if (source.root.op !== "ATOM" || !source.root.atom.unresolvedScope) throw new Error("Missing unresolved fixture");
  const known = new Set(["D001249"]);
  const candidate = (root: typeof baseline.root) => ({ ...source, compiler: "model", root });
  expect(validateModelRule(candidate(source.root), source, known).accepted).toBe(true);
  for (const changes of [{ unresolvedScope: undefined }, { span: "asthma" }, { concept: "D001249" }]) {
    expect(
      validateModelRule(candidate({ op: "ATOM", atom: { ...source.root.atom, ...changes } }), source, known),
    ).toMatchObject({ accepted: false, reason: "qualifier" });
  }
  expect(validateModelRule(candidate({ op: "NOT", arg: source.root }), source, known)).toMatchObject({
    accepted: false,
    reason: "qualifier",
  });
});

test("validator preserves negation and both sides of an exception", () => {
  const [negated, except] = compile({
    id: baseline.trial,
    criteria: [
      { kind: "inc", text: "No asthma" },
      { kind: "exc", text: "Asthma unless diabetes mellitus" },
    ],
  });
  if (negated.root.op !== "NOT" || except.root.op !== "EXCEPT") throw new Error("Missing source scope fixtures");
  const known = new Set(["D001249", "D003920"]);
  for (const source of [negated, except]) {
    expect(validateModelRule({ ...source, compiler: "model" }, source, known).accepted).toBe(true);
  }
  const { main, unless } = except.root;
  for (const [source, root] of [
    [negated, negated.root.arg],
    [except, main],
    [except, { ...except.root, main: unless }],
    [except, { ...except.root, unless: main }],
  ] as const) {
    expect(validateModelRule({ ...source, compiler: "model", root }, source, known)).toMatchObject({
      accepted: false,
      reason: "qualifier",
    });
  }
});

test("validator requires the time window on the original alternative", () => {
  const [source] = compile({
    id: baseline.trial,
    criteria: [{ kind: "inc", text: "Asthma within six months or diabetes mellitus" }],
  });
  if (source.root.op !== "OR") throw new Error("Missing source alternatives");
  const [timed, alternative] = source.root.args;
  if (timed.op !== "ATOM" || !timed.atom.window) throw new Error("Missing source time window");
  const known = new Set(["D001249", "D003920"]);
  expect(validateModelRule({ ...source, compiler: "model" }, source, known).accepted).toBe(true);
  const withoutWindow = { ...timed, atom: { ...timed.atom, window: undefined } };
  const candidate = { ...source, compiler: "model", root: { ...source.root, args: [withoutWindow, alternative] } };
  expect(validateModelRule(candidate, source, known)).toMatchObject({ accepted: false, reason: "qualifier" });
});

test.each([
  ["Creatinine is required to be under 1.5 mg/dL", { cmp: "<", v: 1.5, unit: "mg/dL" }, true],
  ["Creatinine is required to be under 1.5 mg/dL", { cmp: ">", v: 1.5, unit: "mg/dL" }, false],
  ["Creatinine is required to be under 1.5 mg/dL", { cmp: "<", v: 5, unit: "mg/dL" }, false],
  ["creatinine must be no more than 1.5 mg/dL", { cmp: ">", v: 1.5, unit: "mg/dL" }, false],
  ["creatinine must be no  greater than 1.5 mg/dL", { cmp: ">", v: 1.5, unit: "mg/dL" }, false],
  ["creatinine must be no  greater than 1.5 mg/dL", { cmp: "<=", v: 1.5, unit: "mg/dL" }, true],
  ["creatinine must be not > 1.5 mg/dL", { cmp: ">", v: 1.5, unit: "mg/dL" }, false],
  ["creatinine must be not > 1.5 mg/dL", { cmp: "<=", v: 1.5, unit: "mg/dL" }, true],
  ["creatinine was discussed for 1.5 mg/dL", { cmp: "=", v: 1.5, unit: "mg/dL" }, false],
  ["creatinine>=1.5 mg/dL", { cmp: ">=", v: 1.5, unit: "mg/dL" }, true],
  ["creatinine>=1.5 mg/dL", { cmp: "=", v: 1.5, unit: "mg/dL" }, false],
  ["creatinine >= 1.5 mg/dL", { cmp: ">", v: 1.5, unit: "mg/dL" }, false],
  ["creatinine > 1.5 mg/dL", { cmp: ">", v: 1.5, unit: "mg/L" }, false],
  ["required reading must be between 4 and 6 mg/dL", { cmp: "between", v: 4, v2: 6, unit: "mg/dL" }, true],
  ["Platelets 50,000 to 500,000/mm3", { cmp: "between", v: 50000, v2: 500000, unit: "cells/mm³" }, true],
  ["Platelets 50,000 or 500,000/mm3", { cmp: "between", v: 50000, v2: 500000, unit: "cells/mm³" }, false],
  ["ALT > 3 and AST > 5 x ULN", { cmp: ">", v: 5, unit: "× ULN" }, false],
  ["Platelets < 50,000/mm3 or > 500,000/mm3", { cmp: "<", v: 50000, unit: "cells/mm³" }, false],
  ["Platelets < 50,000/mm3 or > 500,000/mm3", { cmp: ">", v: 500000, unit: "cells/mm³" }, false],
  [
    "Platelets 50,000 to 500,000/mm3 and creatinine < 3 mg/dL",
    { cmp: "between", v: 50000, v2: 500000, unit: "cells/mm³" },
    false,
  ],
  ["required reading must be between 4 and 6 mg/dL", { cmp: "between", v: 4, v2: 9, unit: "mg/dL" }, false],
  ["required reading must be between 4 and 6 mg/dL", { cmp: "between", v: 6, v2: 4, unit: "mg/dL" }, false],
  ["BMI should remain below 30", { cmp: "<", v: 30, unit: "kg/m²" }, true],
  ["BMI should remain below 30 mg/K", { cmp: "<", v: 30, unit: "kg/m²" }, false],
  ["ECOG 1 or less", { cmp: "<=", v: 1, unit: "ECOG" }, true],
  ["ECOG 1 or less", { cmp: "=", v: 1, unit: "ECOG" }, false],
  ["ECOG 1, 2", { cmp: "=", v: 1, unit: "ECOG" }, false],
  ["ECOG 1 ECOG", { cmp: "=", v: 1, unit: "ECOG" }, true],
  ["systolic blood pressure remains over 100 mmHg", { cmp: ">", v: 100, unit: "mmHg systolic" }, true],
] satisfies [string, Atom["value"], boolean][])("grounds the value in %s", (span, value, accepted) => {
  const { completion, atom } = mockCompletion();
  completion.text = span;
  Object.assign(atom, { span, concept: undefined, value });
  expect(validateModelRule(completion, { ...baseline, text: span }, concepts).accepted).toBe(accepted);
});

test.each([
  ["within the past three months", {}, false],
  ["during the preceding three months", { within: { n: 3, unit: "month" } }, true],
  ["within the past three months", { within: { n: 3, unit: "month" } }, true],
  ["during the preceding three months", { within: { n: 3, unit: "week" } }, false],
  ["during the preceding three months", { within: { n: 4, unit: "month" } }, false],
  ["during the preceding three months", { since: { n: 3, unit: "month" } }, false],
  ["at least two weeks after surgery", { since: { n: 2, unit: "week" } }, true],
  ["at least two weeks after surgery", { within: { n: 2, unit: "week" } }, false],
] satisfies [string, Atom["window"], boolean][])("grounds the window in %s", (span, window, accepted) => {
  const { completion, atom } = mockCompletion();
  completion.text = span;
  Object.assign(atom, { span, kind: "observation", concept: undefined, value: undefined, window });
  expect(validateModelRule(completion, { ...baseline, text: span }, concepts).accepted).toBe(accepted);
});

test("permits an offered concept with a verbatim atom span that omits the dictionary alias", () => {
  const { completion, atom } = mockCompletion();
  atom.span = "> 1.5 mg/dL";
  expect(validateModelRule(completion, baseline, concepts, concepts).accepted).toBe(true);
  expect(validateModelRule(completion, baseline, concepts, new Set())).toMatchObject({
    accepted: false,
    reason: "concept",
  });
});

test.each([
  ["id", "NCT00000001#6"],
  ["trial", "NCT00000002"],
  ["text", "An unrelated source criterion"],
  ["kind", "exc"],
  ["compiler", "deterministic"],
] as const)("rejects altered %s identity", (field, value) => {
  const { completion } = mockCompletion();
  expect(validateModelRule({ ...completion, [field]: value }, baseline, concepts)).toMatchObject({
    accepted: false,
    reason: "identity",
  });
});

test("rejects blank evidence, incompatible units and altered comparators or range endpoints", () => {
  for (const [changes, reason] of [
    [{ span: " " }, "span"],
    [{ value: { cmp: ">", v: 1.5, unit: "mg/L" } }, "value"],
    [{ value: { cmp: ">=", v: 1.5, unit: "mg/dL" } }, "value"],
    [{ value: { cmp: ">", v: 1.5, v2: 9, unit: "mg/dL" } }, "value"],
  ] as const) {
    const { completion, atom } = mockCompletion();
    Object.assign(atom, changes);
    expect(validateModelRule(completion, baseline, concepts)).toMatchObject({ accepted: false, reason });
  }
});

test.each(["measurement", "observation"] as const)("rejects a %s that drops the stated limit", (kind) => {
  const { completion, atom } = mockCompletion();
  Object.assign(atom, { kind, value: undefined });
  expect(validateModelRule(completion, baseline, concepts)).toMatchObject({ accepted: false, reason: "value" });
});

test.each([
  ["Female participants", true],
  ["male or female", false],
  ["not male", false],
] as const)("requires an unambiguous single-sex clause for a model sex atom", (span, accepted) => {
  const { completion, atom } = mockCompletion();
  completion.text = span;
  Object.assign(atom, { kind: "sex", span, concept: undefined, value: undefined });
  expect(validateModelRule(completion, { ...baseline, text: span }, concepts).accepted).toBe(accepted);
});

test.each([
  ["span", "Serum creatinine > 1.5 mg/dL", "D003404", "mg/dL", 1.5],
  ["concept", "creatinine > 1.5 mg/dL", "D999999", "mg/dL", 1.5],
  ["value", "creatinine > 1.5 mg/dL", "D003404", "mg/K", 1.5],
  ["value", "creatinine > 1.5 mg/dL", "D003404", "mg/dL", 7],
] as const)("rejects ungrounded %s data and returns the V1 expression", (reason, span, concept, unit, v) => {
  const { completion, atom } = mockCompletion();
  const value = atom.value;
  if (!value) throw new Error("Missing comparison in the deterministic fixture");
  Object.assign(atom, { span, concept, value: { ...value, unit, v } });
  expect(validateModelRule(completion, baseline, concepts)).toEqual({
    accepted: false,
    reason,
    rule: { ...baseline, provenance: { validator: "fallback" } },
  });
});

test("replays a validated cache entry across rules and protects model and prompt identity", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ariadne-compile-cache-"));
  try {
    expect(await readCompileCache(dir, baseline, identity, concepts)).toBeUndefined();
    const accepted = validateModelRule(mockCompletion().completion, baseline, concepts);
    await writeCompileCache(dir, accepted, identity);
    await writeCompileCache(dir, accepted, identity);
    const paths = readdirSync(dir);
    expect(paths).toHaveLength(1);
    const another = { ...baseline, id: "NCT00000002#2", trial: "NCT00000002" };
    expect(await readCompileCache(dir, another, identity, concepts)).toMatchObject({
      accepted: true,
      rule: { id: another.id, root: baseline.root },
    });
    expect(
      await readCompileCache(dir, baseline, { ...identity, promptHash: "b".repeat(64) }, concepts),
    ).toBeUndefined();
    expect(await readCompileCache(dir, baseline, { ...identity, model: "another" }, concepts)).toBeUndefined();
    expect(await readCompileCache(dir, baseline, identity, new Set())).toMatchObject({
      accepted: false,
      reason: "concept",
    });
    writeFileSync(join(dir, paths[0]), "{");
    expect(await readCompileCache(dir, baseline, identity, concepts)).toMatchObject({
      accepted: false,
      reason: "schema",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("projects a Chia AND relation with a scoped negation onto a compiled rule", () => {
  const text = "Asthma and no diabetes mellitus\r\n";
  const ann = [
    "T1\tCondition 0 6\tAsthma",
    "T2\tCondition 14 31\tdiabetes mellitus",
    "T3\tNegation 11 13\tno",
    "R1\tAND Arg1:T1 Arg2:T2",
    "R2\tHas_negation Arg1:T2 Arg2:T3",
  ].join("\n");
  const parsed = parseChiaDocument(text, ann);
  expect(parsed.dropped).toBe(0);
  expect(parsed.rows).toHaveLength(1);
  const [row] = parsed.rows;
  const [rule] = compile({ id: "NCT00000001", criteria: [{ kind: "inc", text: row.text }] });
  expect(projectCompiledRule(row.text, rule.root, mesh.dict)).toEqual(row.gold);
});
