/** Ground claims about trial eligibility or patient facts in local evidence. */
import type { ClaimCheck, Fact, PatientGraph, Verdict } from "./contracts.js";
import { sentences } from "./text.js";
import { convertRuleValue } from "./units.js";

const positive = /\b(?:eligible|qualif(?:y|ies)|meets (?:the )?(?:eligibility|inclusion) criteria|can enroll)\b/i;
const negative =
  /\b(?:ineligible|ruled out|cannot enroll|can['’]t enroll|(?:no longer|never|not(?: yet| currently)?|(?:isn|aren|wasn|weren|doesn|don|didn)['’]t)\s+(?:be\s+)?(?:eligible|qualif(?:y|ies)|meet(?:s)? (?:the )?(?:eligibility|inclusion) criteria))\b/gi;
const tentative =
  /\b(?:may|might|maybe|possibly|potentially|likely|unlikely|unknown|uncertain|insufficient|if|not (?:sure|necessarily)|(?:can['’]t|cannot) (?:tell|determine|confirm)|(?:don['’]t|do not) think|(?:not|never|isn['’]t|aren['’]t) (?:ineligible|ruled out))\b/i;
const accession = /\bNCT[0-9][A-Z0-9]*\b/gi;

function assertionScopes(text: string): string[] {
  const pieces = text.split(/\s*;\s*|\s+(?:but|whereas|while|and)\s+/i);
  return pieces.length > 1 &&
    pieces.every(
      (piece) => /\bNCT[0-9]/i.test(piece) && (positive.test(piece) || piece.replace(negative, "") !== piece),
    )
    ? pieces
    : [text];
}

function trialClaim(
  claim: ClaimCheck["claim"],
  verdict: Verdict | undefined,
  exclusions: ReadonlySet<string>,
): ClaimCheck {
  if (!verdict || verdict.state === "needs_checking") {
    const demographic = verdict?.demographics?.find(({ value }) => value === "unknown");
    return { claim, result: "unverifiable", ...(demographic && { demographic }) };
  }
  const verified = (verdict.state === "eligible") === (claim.says === "eligible");
  const decisive =
    verdict.state === "ruled_out"
      ? verdict.rules.find(({ rule, value }) => exclusions.has(rule) && value === "true")
      : verdict.rules.find(({ value }) => value === "true");
  const demographic = verdict.demographics?.find(({ value }) => value === "false");
  return {
    claim,
    result: verified ? "verified" : "contradicted",
    rule: decisive?.rule,
    proof: decisive?.proof,
    ...(demographic && { demographic }),
  };
}

function factResult(assertion: Fact, facts: readonly Fact[]): ClaimCheck["result"] {
  if (assertion.certainty !== "present" && assertion.certainty !== "absent") return "unverifiable";
  const matches = new Set<boolean>();
  for (const fact of facts) {
    if (fact.concept !== assertion.concept || (fact.certainty !== "present" && fact.certainty !== "absent")) continue;
    if (assertion.when?.at && assertion.when.at !== fact.when?.at) continue;
    if (fact.certainty !== assertion.certainty) {
      matches.add(false);
    } else if (!assertion.value) {
      matches.add(true);
    } else if (fact.value) {
      const converted = convertRuleValue(fact.value.v, fact.value.unit, assertion.value.unit);
      if (converted !== undefined) matches.add(converted === assertion.value.v);
    }
  }
  if (matches.size !== 1) return "unverifiable";
  return matches.has(true) ? "verified" : "contradicted";
}

/** Check each recognized assertion against the same patient graph and current trial verdicts. */
export function checkClaims(
  answer: string,
  patient: PatientGraph,
  verdicts: ReadonlyMap<string, Verdict>,
  readAssertions: (text: string) => readonly Fact[],
  exclusions: ReadonlySet<string>,
): ClaimCheck[] {
  const checks: ClaimCheck[] = [];
  for (const text of sentences(answer).flatMap(({ text }) => assertionScopes(text))) {
    const ids = [...new Set(text.match(accession)?.map((id) => id.toUpperCase()))];
    const remainder = text.replace(negative, "");
    const denied = remainder !== text;
    const affirmed = positive.test(remainder);
    const says = denied ? "not_eligible" : affirmed ? "eligible" : undefined;
    if (ids.length || says) {
      if (!says) continue;
      if (ids.length !== 1 || (denied && affirmed) || tentative.test(text)) {
        checks.push({
          claim: { text, says, ...(ids.length === 1 && /^NCT\d{8}$/.test(ids[0]) && { trial: ids[0] }) },
          result: "unverifiable",
        });
        continue;
      }
      const trial = ids[0];
      if (!/^NCT\d{8}$/.test(trial)) {
        checks.push({ claim: { text, says }, result: "unverifiable" });
        continue;
      }
      checks.push(trialClaim({ trial, text, says }, verdicts.get(trial), exclusions));
      continue;
    }
    const assertions = readAssertions(text);
    if (!assertions.length) continue;
    const results = assertions.map((fact) => factResult(fact, patient.facts));
    const result = results.every((value) => value === "verified")
      ? "verified"
      : results.includes("contradicted")
        ? "contradicted"
        : "unverifiable";
    checks.push({ claim: { text, says: "fact" }, result });
  }
  return checks;
}
