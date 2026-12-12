import { expect, test } from "vitest";
import { parseRuleValue } from "../../src/core/compiler/patterns.js";
import { convertRuleValue, normalizeRuleUnit } from "../../src/core/units.js";

test.each([
  ["%", "%"],
  ["MG/DL", "mg/dL"],
  ["G/dL", "g/dL"],
  ["mg/L", "mg/L"],
  ["μmol/L", "umol/L"],
  ["mmol/L", "mmol/L"],
  ["u/l", "U/L"],
  ["iu/l", "IU/L"],
  ["g/l", "g/L"],
  ["ng/ml", "ng/mL"],
  ["mL/min/1.73 m²", "mL/min/1.73 m²"],
  ["mL/min", "mL/min"],
  ["kg/m²", "kg/m²"],
  ["10⁹/L", "10^9/L"],
  ["×10⁹/L", "10^9/L"],
  ["10³/µL", "10^3/µL"],
  ["x10³/µL", "10^3/µL"],
  ["cells/μL", "cells/µL"],
  ["cells/mm³", "cells/mm³"],
  ["/uL", "cells/µL"],
  ["/mm³", "cells/mm³"],
  ["mm Hg", "mmHg"],
  ["ms", "ms"],
  ["msec", "ms"],
  ["milliseconds", "ms"],
  ["ULN", "× ULN"],
  ["×ULN", "× ULN"],
  ["yr", "year"],
  ["yrs", "year"],
  ["year", "year"],
  ["years", "year"],
  ["month", "month"],
  ["months", "month"],
  ["week", "week"],
  ["weeks", "week"],
  ["day", "day"],
  ["days", "day"],
  ["ecog", "ECOG"],
  ["kps", "KPS"],
])("normalizes %s to its recorded canonical unit", (surface, canonical) => {
  expect(normalizeRuleUnit(surface)).toBe(canonical);
});

test.each([
  [1, "g/dL", "mg/L", 10000],
  [1, "g/L", "mg/dL", 100],
  [1000, "ng/mL", "mg/L", 1],
  [1, "mmol/L", "µmol/L", 1000],
  [1000, "cells/µL", "10³/µL", 1],
  [1000, "cells/mm³", "10⁹/L", 1],
  [12, "months", "years", 1],
  [52.1775, "weeks", "year", 1],
  [365.25, "days", "years", 1],
] as const)("converts %s %s to %s without crossing dimensions", (value, from, to, expected) => {
  expect(convertRuleValue(value, from, to)).toBeCloseTo(expected, 10);
  expect(convertRuleValue(expected, to, from)).toBeCloseTo(value, 10);
});

test.each([
  ["<", "<"],
  ["<=", "<="],
  ["≤", "<="],
  ["LESS THAN", "<"],
  ["less than or equal to", "<="],
  ["at most", "<="],
  ["no more than", "<="],
  [">", ">"],
  [">=", ">="],
  ["≥", ">="],
  ["greater than", ">"],
  ["greater than or equal to", ">="],
  ["at least", ">="],
  ["no less than", ">="],
  ["=", "="],
  ["equal to", "="],
])("parses the complete comparison introducer %s", (surface, cmp) => {
  expect(parseRuleValue(`Serum creatinine ${surface} 1.5 MG/DL`)).toEqual({ cmp, v: 1.5, unit: "mg/dL" });
});

test("requires compatible units and a named quantity for a bare value or range", () => {
  expect(parseRuleValue("ECOG 0 ECOG")).toEqual({ cmp: "=", v: 0, unit: "ECOG" });
  expect(parseRuleValue("ECOG 0 mg/dL")).toBeUndefined();
  expect(parseRuleValue("1 to 4 mg/dL")).toBeUndefined();
  expect(parseRuleValue("1 mg/dL")).toBeUndefined();
  expect(parseRuleValue("HbA1c BETWEEN 4 AND 4 %")).toEqual({ cmp: "between", v: 4, v2: 4, unit: "%" });
  expect(parseRuleValue("HbA1c 6 to 5 %")).toBeUndefined();
  expect(parseRuleValue("HbA1c 4 to 6")).toBeUndefined();
  expect(parseRuleValue("HbA1c 4")).toBeUndefined();
  expect(parseRuleValue("Creatinine 1 MG/DL")).toEqual({ cmp: "=", v: 1, unit: "mg/dL" });
});

test("keeps the numeric scan anchored to the measurement or age label", () => {
  expect(parseRuleValue("General requirements: age>= 18 years")).toEqual({ cmp: ">=", v: 18, unit: "year" });
  expect(parseRuleValue("Age: 21 years")).toEqual({ cmp: "=", v: 21, unit: "year" });
  expect(parseRuleValue("HbA1c (( 7%")).toEqual({ cmp: "=", v: 7, unit: "%" });
  expect(parseRuleValue("HbA1c was expected to be 7%")).toBeUndefined();
  expect(parseRuleValue("HbA1c was of 7%")).toEqual({ cmp: "=", v: 7, unit: "%" });
});
