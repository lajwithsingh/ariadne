import { expect, test } from "vitest";
import { checkClaims } from "../../src/core/claims.js";
import type { PatientGraph, Verdict } from "../../src/core/contracts.js";

const patient: PatientGraph = {
  id: "synthetic",
  refDate: "2021-04-27",
  facts: [{ concept: "D003920", certainty: "present", span: "diabetes" }],
};
const good = "NCT00000001";
const excluded = "NCT00000002";
const rule = excluded + "#1";
const verdicts = new Map<string, Verdict>([
  [good, { trial: good, state: "eligible", rules: [] }],
  [
    excluded,
    {
      trial: excluded,
      state: "ruled_out",
      rules: [
        {
          rule,
          value: "true",
          proof: { atom: { kind: "condition", span: "Diabetes" }, value: "true", reason: "Documented diabetes" },
        },
      ],
    },
  ],
]);

test("checks planted wrong IDs, invented trials, ignored exclusions and correct positive and negative claims", () => {
  const answer = [
    `The patient is eligible for ${excluded}.`,
    "The patient is eligible for NCT12.",
    "The patient qualifies for NCT99999999.",
    `The patient qualifies for ${good}.`,
    `The patient is not eligible for ${excluded}.`,
    `The patient might qualify for ${good}.`,
    "The patient denies diabetes.",
  ].join(" ");
  const checks = checkClaims(
    answer,
    patient,
    verdicts,
    () => [{ concept: "D003920", certainty: "absent", span: "diabetes" }],
    new Set([rule]),
  );
  expect(checks.map(({ result }) => result)).toEqual([
    "contradicted",
    "unverifiable",
    "unverifiable",
    "verified",
    "verified",
    "unverifiable",
    "contradicted",
  ]);
  expect(checks[0]).toMatchObject({ rule, proof: { value: "true" } });
});

test("keeps conflicting and unsupported facts unresolved and converts documented measurements", () => {
  const reading = {
    concept: "assay",
    certainty: "present" as const,
    span: "A synthetic assay",
    when: { at: "2021-04-26" },
    value: { v: 20, unit: "mg/L" },
  };
  const record = { ...patient, facts: [...patient.facts, reading] };
  const claim = (assertion: typeof reading, context = record) =>
    checkClaims("The assay was recorded.", context, verdicts, () => [assertion], new Set())[0]?.result;
  expect(claim({ ...reading, value: { v: 2, unit: "mg/dL" } })).toBe("verified");
  expect(claim({ ...reading, value: { v: 3, unit: "mg/dL" } })).toBe("contradicted");
  expect(claim({ ...reading, value: { v: 2, unit: "mmHg" } })).toBe("unverifiable");
  expect(claim({ ...reading, when: { at: "2021-04-25" } })).toBe("unverifiable");
  expect(claim(reading, { ...record, facts: [...record.facts, { ...reading, value: { v: 5, unit: "mg/L" } }] })).toBe(
    "unverifiable",
  );
  expect(checkClaims(`See ${good}. Irrelevant filler.`, patient, verdicts, () => [], new Set())).toEqual([]);
  expect(checkClaims("The patient is eligible.", patient, verdicts, () => [], new Set())[0]?.result).toBe(
    "unverifiable",
  );
});

test.each(["is not yet eligible", "is no longer eligible", "isn't eligible", "isn’t eligible", "doesn't qualify"])(
  "interprets %s as a negative claim",
  (predicate) => {
    expect(
      checkClaims(`The patient ${predicate} for ${good}.`, patient, verdicts, () => [], new Set([rule])),
    ).toMatchObject([{ claim: { says: "not_eligible", trial: good }, result: "contradicted" }]);
  },
);

test("uses scoped claims and leaves uncertain or malformed trial references unresolved", () => {
  const checked = checkClaims(
    `The patient qualifies for ${good} but is not yet eligible for ${excluded}. ` +
      `She may no longer qualify for ${good}. She is eligible for NCT123. ` +
      `She is eligible for ${good} and ${excluded}. The patient is eligible for ${good}.`,
    patient,
    verdicts,
    () => [],
    new Set([rule]),
  );
  expect(checked.map(({ claim, result }) => [claim.trial, result])).toEqual([
    [good, "verified"],
    [excluded, "verified"],
    [good, "unverifiable"],
    [undefined, "unverifiable"],
    [undefined, "unverifiable"],
    [good, "verified"],
  ]);
});

test.each([
  `She is not ineligible for ${good}.`,
  `The patient is never ruled out of ${good}.`,
  `She isn't ineligible for ${good}.`,
])("leaves the double negative %s unverifiable", (answer) => {
  const [check] = checkClaims(answer, patient, verdicts, () => [], new Set([rule]));
  expect(check.result).toBe("unverifiable");
});
