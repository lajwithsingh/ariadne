/** Registry demographic requirements shared by the compiler and evaluator. */
import type { DemographicEvidence, PatientGraph, Verdict } from "./contracts.js";

type RegistryDemographics = { minAge: number | null; maxAge: number | null; sex: string };

/** Check each explicit registry age bound and sex restriction against the available record. */
export function registryDemographics(
  { age, sex }: Pick<PatientGraph, "age" | "sex">,
  { minAge, maxAge, sex: requiredSex }: RegistryDemographics,
): DemographicEvidence[] {
  const checks: DemographicEvidence[] = [];
  for (const [constraint, required, result] of [
    ["minimum_age", minAge, age != null && minAge != null && age >= minAge],
    ["maximum_age", maxAge, age != null && maxAge != null && age <= maxAge],
  ] as const) {
    if (required === null) continue;
    const bound = constraint === "minimum_age" ? "minimum" : "maximum";
    checks.push({
      constraint,
      required,
      value: age == null ? "unknown" : result ? "true" : "false",
      reason:
        `The registry requires a ${bound} age of ${required} years.` +
        (age == null ? " Age is missing from the note." : ""),
    });
  }
  if (requiredSex === "male" || requiredSex === "female") {
    checks.push({
      constraint: "sex",
      required: requiredSex,
      value: sex == null ? "unknown" : sex === requiredSex ? "true" : "false",
      reason:
        `The registry requires participants to be ${requiredSex}.` +
        (sex == null ? " Sex is missing from the note." : ""),
    });
  }
  return checks;
}

/** Combine registry checks with a clinical verdict while retaining decisive evidence. */
export function withRegistryDemographics(verdict: Verdict, checks: DemographicEvidence[]): Verdict {
  if (!checks.length) return verdict;
  const state = checks.some(({ value }) => value === "false")
    ? "ruled_out"
    : verdict.state === "eligible" && checks.some(({ value }) => value === "unknown")
      ? "needs_checking"
      : verdict.state;
  return { ...verdict, state, demographics: checks };
}

/** Read a grounded single-sex requirement from supported registry wording. */
export function singleSexRequirement(text: string): "male" | "female" | undefined {
  const match =
    /^(?:(?:biological )?(?:sex|gender)\s*[:=]?\s*)?(female|male)(?:\s+(?:participant|patient)s?)?\.?$/i.exec(
      text.trim(),
    );
  const value = match?.[1].toLowerCase();
  if (value === "male" || value === "female") return value;
}
