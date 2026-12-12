/** Canonical units recognized by deterministic compilation and validation. */
const aliases: Readonly<Record<string, string>> = {
  "%": "%",
  "mg/dl": "mg/dL",
  "g/dl": "g/dL",
  "mg/l": "mg/L",
  "umol/l": "umol/L",
  "mmol/l": "mmol/L",
  "u/l": "U/L",
  "iu/l": "IU/L",
  "g/l": "g/L",
  "ng/ml": "ng/mL",
  "ml/min/1.73m2": "mL/min/1.73 m²",
  "ml/min": "mL/min",
  "kg/m2": "kg/m²",
  "10^9/l": "10^9/L",
  "x10^9/l": "10^9/L",
  "10^3/ul": "10^3/µL",
  "x10^3/ul": "10^3/µL",
  "cells/ul": "cells/µL",
  "cells/mm3": "cells/mm³",
  "/ul": "cells/µL",
  "/mm3": "cells/mm³",
  mmhg: "mmHg",
  mmhgsystolic: "mmHg systolic",
  mmhgdiastolic: "mmHg diastolic",
  ms: "ms",
  msec: "ms",
  milliseconds: "ms",
  uln: "× ULN",
  xuln: "× ULN",
  yr: "year",
  yrs: "year",
  year: "year",
  years: "year",
  month: "month",
  months: "month",
  week: "week",
  weeks: "week",
  day: "day",
  days: "day",
  ecog: "ECOG",
  kps: "KPS",
};

/** Normalize a known unit while leaving unsupported units unresolved. */
export function normalizeRuleUnit(unit: string): string | undefined {
  const key = unit
    .toLowerCase()
    .replace(/\s/g, "")
    .replace(/[µμ]/g, "u")
    .replace(/×/g, "x")
    .replace(/²/g, "2")
    .replace(/10³/g, "10^3")
    .replace(/³/g, "3")
    .replace(/⁹/g, "^9");
  return Object.hasOwn(aliases, key) ? aliases[key] : undefined;
}

const conversions: Readonly<Record<string, readonly [dimension: string, factor: number]>> = {
  "mg/L": ["mass per litre", 1],
  "mg/dL": ["mass per litre", 10],
  "g/L": ["mass per litre", 1_000],
  "g/dL": ["mass per litre", 10_000],
  "ng/mL": ["mass per litre", 0.001],
  "umol/L": ["amount per litre", 1],
  "mmol/L": ["amount per litre", 1_000],
  "cells/µL": ["cells per microlitre", 1],
  "cells/mm³": ["cells per microlitre", 1],
  "10^9/L": ["cells per microlitre", 1_000],
  "10^3/µL": ["cells per microlitre", 1_000],
  year: ["age in years", 1],
  month: ["age in years", 1 / 12],
  week: ["age in years", 1 / 52.1775],
  day: ["age in years", 1 / 365.25],
};

/** Convert a value between explicitly compatible units without analyte-specific assumptions. */
export function convertRuleValue(value: number, source: string, target: string): number | undefined {
  const from = normalizeRuleUnit(source);
  const to = normalizeRuleUnit(target);
  if (!from || !to || !Number.isFinite(value)) return;
  if (from === to) return value;
  const origin = Object.hasOwn(conversions, from) ? conversions[from] : undefined;
  const destination = Object.hasOwn(conversions, to) ? conversions[to] : undefined;
  if (!origin || !destination || origin[0] !== destination[0]) return;
  const converted = (value * origin[1]) / destination[1];
  return Number.isFinite(converted) ? converted : undefined;
}
