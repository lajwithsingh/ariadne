/** Validate offline model output against the exact registry criterion and known vocabulary. */
import { compiledRuleSchema, type CompiledRule, type Expr } from "../contracts.js";
import { singleSexRequirement } from "../demographics.js";
import { ruleQualifiers } from "../text.js";
import { expressionAtoms } from "./deterministic.js";
import { groundedValue, groundedWindow, hasUnreadNumericLimit } from "./patterns.js";

/** Reasons a model rule is replaced by its deterministic baseline. */
export const rejectionReasons = [
  "schema",
  "identity",
  "span",
  "concept",
  "value",
  "qualifier",
  "truncated",
  "invalid_json",
] as const;

/** A structurally valid model rule or its deterministic fallback and rejection code. */
export type RuleValidation =
  | { accepted: true; rule: CompiledRule }
  | { accepted: false; reason: (typeof rejectionReasons)[number]; rule: CompiledRule };

/** Keep the deterministic rule and record why a model result could not be used. */
export function modelFallback(
  baseline: CompiledRule,
  reason: Extract<RuleValidation, { accepted: false }>["reason"],
): Extract<RuleValidation, { accepted: false }> {
  return {
    accepted: false,
    reason,
    rule: { ...baseline, provenance: { ...baseline.provenance, validator: "fallback" } },
  };
}

function preservesScope(source: Expr, candidate: Expr, nested = false): boolean {
  if (source.op === "ATOM") {
    const atom = source.atom;
    const unknown = atom.unresolvedScope;
    if (!nested && !unknown && !atom.qualifier?.length && !atom.window) return true;
    if (candidate.op !== "ATOM") return false;
    const offered = candidate.atom;
    if (unknown)
      return offered.unresolvedScope === true && offered.span === atom.span && !offered.concept && !offered.value;
    return (
      (atom.span.includes(offered.span) || offered.span.includes(atom.span)) &&
      offered.concept === atom.concept &&
      (!atom.value || Boolean(offered.value)) &&
      (!atom.window || JSON.stringify(offered.window) === JSON.stringify(atom.window)) &&
      (atom.qualifier ?? []).every((term) => ruleQualifiers(offered.span).includes(term))
    );
  }
  if (source.op === "NOT") return candidate.op === "NOT" && preservesScope(source.arg, candidate.arg, true);
  if (source.op === "EXCEPT")
    return (
      candidate.op === "EXCEPT" &&
      preservesScope(source.main, candidate.main, true) &&
      preservesScope(source.unless, candidate.unless, true)
    );
  if (candidate.op !== source.op || source.args.length !== candidate.args.length) return false;
  const available = [...candidate.args];
  return source.args.every((arg) => {
    const index = available.findIndex((matching) => preservesScope(arg, matching, true));
    if (index === -1) return false;
    available.splice(index, 1);
    return true;
  });
}

/** Return a model rule only when its identity, spans, concepts and values are grounded. */
export function validateModelRule(
  candidate: unknown,
  baseline: CompiledRule,
  concepts: ReadonlySet<string>,
  offeredConcepts?: ReadonlySet<string>,
): RuleValidation {
  const fallback = (reason: Extract<RuleValidation, { accepted: false }>["reason"]) => modelFallback(baseline, reason);
  const parsed = compiledRuleSchema.safeParse(candidate);
  if (!parsed.success) return fallback("schema");
  const rule = parsed.data;
  if (
    rule.compiler !== "model" ||
    rule.id !== baseline.id ||
    rule.trial !== baseline.trial ||
    rule.kind !== baseline.kind ||
    rule.text !== baseline.text
  ) {
    return fallback("identity");
  }
  let leafCount = 0;
  for (const { atom } of expressionAtoms(rule.root)) {
    leafCount++;
    if (!atom.span.trim() || !baseline.text.includes(atom.span)) return fallback("span");
    if (atom.concept !== undefined && (!concepts.has(atom.concept) || offeredConcepts?.has(atom.concept) === false))
      return fallback("concept");
    if (atom.kind === "sex" && !singleSexRequirement(atom.span)) return fallback("schema");
    if (hasUnreadNumericLimit(atom)) return fallback("value");
    if (atom.window && !groundedWindow(atom.span, atom.window)) return fallback("value");
    if (atom.value) {
      const unit = groundedValue(atom.span, atom.value);
      if (!unit) return fallback("value");
      atom.value.unit = unit;
    }
    const grounded = ruleQualifiers(atom.span);
    if (grounded.length) atom.qualifier = [...new Set([...(atom.qualifier ?? []), ...grounded])];
  }
  if (!leafCount) return fallback("schema");
  if (!preservesScope(baseline.root, rule.root)) return fallback("qualifier");
  return { accepted: true, rule: { ...rule, provenance: { ...rule.provenance, validator: "pass" } } };
}
