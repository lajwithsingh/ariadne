/** Evaluate compiled eligibility rules against typed evidence supplied by the graph. */
import type { Atom, CompiledRule, Expr, Fact, PatientGraph, Proof, Tri, Verdict } from "../contracts.js";
import { hasUnreadNumericLimit } from "../compiler/patterns.js";
import { singleSexRequirement } from "../demographics.js";
import { dateFromEpochDay, shiftCalendarDate, utcEpochDay } from "../temporal.js";
import { supportsQualifier } from "../text.js";
import { convertRuleValue } from "../units.js";
import { kleeneAnd, kleeneNot, kleeneOr } from "./kleene.js";

/** One documented fact and the named path relating it to the rule concept. */
export interface AtomCandidate {
  fact: Fact;
  path: readonly string[];
  viaClass?: boolean;
}

type PatientContext = Pick<PatientGraph, "age" | "sex" | "refDate">;
type Candidates = (rule: CompiledRule, atom: Atom) => readonly AtomCandidate[];
type Outcome = { value: Tri; proof: Proof };

/** Select evidence ablations or collect leaf proofs for hypothetical route search. */
export interface EvaluationOptions {
  ignoreWindows?: boolean;
  unknownAsTrue?: boolean;
  routeEvidence?: boolean;
}

function eventDate(fact: Fact, refDay: number): Date | undefined {
  if (fact.when?.at) return dateFromEpochDay(utcEpochDay(fact.when.at));
  if (fact.when?.agoDays !== undefined) return dateFromEpochDay(refDay - fact.when.agoDays);
}

/** Compare one measurement to a compiled limit using only known compatible units. */
export function compareRuleValue(amount: number, from: string, limit: NonNullable<Atom["value"]>): Tri {
  const value = convertRuleValue(amount, from, limit.unit);
  if (value === undefined) return "unknown";
  const outcome: Record<Exclude<typeof limit.cmp, "between">, boolean> = {
    "<": value < limit.v,
    "<=": value <= limit.v,
    ">": value > limit.v,
    ">=": value >= limit.v,
    "=": value === limit.v,
  };
  if (limit.cmp !== "between") return outcome[limit.cmp] ? "true" : "false";
  if (limit.v2 === undefined || limit.v2 < limit.v) return "unknown";
  return value >= limit.v && value <= limit.v2 ? "true" : "false";
}

function factProof(atom: Atom, { fact, path }: AtomCandidate, refDay: number): Proof {
  const chain = path.join(" → ");
  const evidence = { atom, fact, path: [...path] };
  if (fact.certainty === "possible" || fact.certainty === "family") {
    return {
      ...evidence,
      value: "unknown",
      reason: `The record describes ${chain} as ${fact.certainty === "family" ? "family history" : "uncertain"}.`,
    };
  }
  if (fact.certainty === "absent") {
    return path.length === 1
      ? { ...evidence, value: "false", reason: `The record explicitly denies ${chain}.` }
      : { ...evidence, value: "unknown", reason: `Denial of ${chain} does not rule out the broader concept.` };
  }
  const resolved = fact.certainty === "past" && /\b(?:resolved|remitted|in remission)\b/i.test(fact.span);
  const qualifiers = atom.qualifier?.filter((text) => !(atom.window && /^(?:within|recent)$/i.test(text)));
  if (
    (!atom.window && resolved && atom.kind === "condition") ||
    qualifiers?.some((qualifier) => !supportsQualifier(fact.span, qualifier))
  ) {
    return { ...evidence, value: "unknown", reason: `The record does not establish the required status of ${chain}.` };
  }
  if (atom.window) {
    const date = eventDate(fact, refDay);
    const ref = dateFromEpochDay(refDay);
    if (!date || !Number.isFinite(date.valueOf()) || date > ref) {
      return { ...evidence, value: "unknown", reason: `The record has no usable date for ${chain}.` };
    }
    const { within, since } = atom.window;
    if ((within && date < shiftCalendarDate(ref, within, -1)) || (since && ref < shiftCalendarDate(date, since, 1))) {
      return { ...evidence, value: "false", reason: `${chain} falls outside the rule's time window.` };
    }
  }
  if (atom.value) {
    const value = fact.value ? compareRuleValue(fact.value.v, fact.value.unit, atom.value) : "unknown";
    const text = {
      true: "meets the required measurement",
      false: "is outside the required measurement",
      unknown: "has no comparable measurement",
    };
    return { ...evidence, value, reason: `${chain} ${text[value]}.` };
  }
  return { ...evidence, value: "true", reason: `The record documents ${chain}.` };
}

function atomProof(atom: Atom, patient: PatientContext, candidates: readonly AtomCandidate[]): Proof {
  if (atom.kind === "age" || atom.kind === "sex") {
    const sex = atom.kind === "sex" ? singleSexRequirement(atom.span) : undefined;
    const value =
      atom.kind === "age"
        ? atom.value && patient.age !== undefined
          ? compareRuleValue(patient.age, "year", atom.value)
          : "unknown"
        : sex && patient.sex
          ? patient.sex === sex
            ? "true"
            : "false"
          : "unknown";
    const reason = {
      true: "meets the documented limit",
      false: "is outside the documented limit",
      unknown: "cannot be checked with the available record",
    };
    return { atom, value, reason: `The ${atom.kind} requirement ${reason[value]}.` };
  }
  const refDay = utcEpochDay(patient.refDate);
  const proofs = candidates.map((candidate) => factProof(atom, candidate, refDay));
  const passed = proofs.find(({ value }) => value === "true");
  const failed = proofs.find(({ value }) => value === "false");
  if (passed && failed) {
    if (atom.window && failed.fact?.certainty !== "absent" && !atom.value) return passed;
    return { ...passed, value: "unknown", reason: "The record contains conflicting evidence for this requirement." };
  }
  return (
    passed ??
    failed ??
    proofs[0] ?? { atom, value: "unknown", reason: "The record has no linked evidence for this requirement." }
  );
}

function evaluateExpression(
  expr: Expr,
  patient: PatientContext,
  candidates: (atom: Atom) => readonly AtomCandidate[],
  options: EvaluationOptions,
  alternatives?: Proof[],
): Outcome {
  const evaluate = (child: Expr) => evaluateExpression(child, patient, candidates, options, alternatives);
  switch (expr.op) {
    case "ATOM": {
      if (hasUnreadNumericLimit(expr.atom)) {
        return {
          value: "unknown",
          proof: { atom: expr.atom, value: "unknown", reason: "The rule's numeric limit could not be interpreted." },
        };
      }
      if (expr.atom.unresolvedScope) {
        return {
          value: "unknown",
          proof: {
            atom: expr.atom,
            value: "unknown",
            reason: "This criterion requires source review before it can be decided.",
          },
        };
      }
      const atom =
        options.ignoreWindows && expr.atom.window
          ? {
              ...expr.atom,
              window: undefined,
              qualifier: expr.atom.qualifier?.filter((word) => !/^(?:within|recent)$/i.test(word)),
            }
          : expr.atom;
      const proof = atomProof(atom, patient, candidates(expr.atom));
      alternatives?.push(proof);
      const value = options.unknownAsTrue && proof.value === "unknown" ? "true" : proof.value;
      return { value, proof };
    }
    case "NOT": {
      const result = evaluate(expr.arg);
      return {
        value: kleeneNot(result.value),
        proof: { ...result.proof, reason: `This clause negates the finding: ${result.proof.reason}` },
      };
    }
    case "EXCEPT": {
      const main = evaluate(expr.main);
      const exception = evaluate(expr.unless);
      const value = kleeneAnd(main.value, kleeneNot(exception.value));
      if (main.value === "false" || exception.value === "false") return { value, proof: main.proof };
      return { value, proof: { ...exception.proof, reason: `The rule has an exception: ${exception.proof.reason}` } };
    }
    case "AND":
    case "OR": {
      const conjunction = expr.op === "AND";
      const outcomes = expr.args.map(evaluate);
      const value = outcomes.reduce<Tri>(
        (state, outcome) => (conjunction ? kleeneAnd(state, outcome.value) : kleeneOr(state, outcome.value)),
        conjunction ? "true" : "false",
      );
      const decisive = outcomes.find((outcome) => outcome.value === value);
      if (!decisive) throw new Error("A compiled Boolean rule requires evidence from at least one operand");
      return { value, proof: decisive.proof };
    }
  }
}

/** Evaluate one trial with the documented facts and graph candidates, without performing I/O. */
export function evaluateTrial(
  trial: string,
  rules: readonly CompiledRule[],
  patient: PatientContext,
  candidates: Candidates,
  options: EvaluationOptions = {},
): Verdict {
  if (rules.some((rule) => rule.trial !== trial)) throw new Error("A compiled rule belongs to a different trial");
  const outcomes = rules.map((rule) => {
    const alternatives: Proof[] | undefined = options.routeEvidence ? [] : undefined;
    return {
      ...evaluateExpression(rule.root, patient, (atom) => candidates(rule, atom), options, alternatives),
      rule: rule.id,
      kind: rule.kind,
      ...(alternatives && { alternatives }),
    };
  });
  const state = outcomes.some(({ kind, value }) => kind === "exc" && value === "true")
    ? "ruled_out"
    : outcomes.length > 0 && outcomes.every(({ kind, value }) => value === (kind === "inc" ? "true" : "false"))
      ? "eligible"
      : "needs_checking";
  return {
    trial,
    state,
    rules: outcomes.map(({ rule, value, proof, alternatives }) => ({
      rule,
      value,
      proof,
      ...(alternatives && { alternatives }),
    })),
  };
}
