/** Versioned data contracts shared by compilation, ranking, explanations and tools. */
import { z } from "zod";

/** Current serialized Ariadne contract version. */
export const schemaVersion = 1;

/** The assertion carried by a patient fact. */
export const certaintySchema = z.enum(["present", "absent", "possible", "past", "family"]);
/** A patient fact's assertion state. */
export type Certainty = z.infer<typeof certaintySchema>;

/** The three outcomes of evaluating an eligibility expression. */
export const triSchema = z.enum(["true", "false", "unknown"]);
/** A three-valued result. */
export type Tri = z.infer<typeof triSchema>;

/** A rule-relative duration with its original calendar unit. */
export const durationSchema = z.strictObject({
  n: z.number().nonnegative(),
  unit: z.enum(["day", "week", "month", "year"]),
});
/** A duration used in a rule window. */
export type Duration = z.infer<typeof durationSchema>;

const comparisonSchema = z.strictObject({
  cmp: z.enum(["<", "<=", ">", ">=", "=", "between"]),
  v: z.number(),
  v2: z.number().optional(),
  unit: z.string(),
});

/** A leaf of an eligibility expression, anchored to verbatim rule text. */
export const atomSchema = z.strictObject({
  kind: z.enum(["condition", "drug", "procedure", "measurement", "observation", "age", "sex"]),
  concept: z.string().optional(),
  span: z.string().min(1),
  qualifier: z.array(z.string()).optional(),
  unresolvedScope: z.literal(true).optional(),
  value: comparisonSchema.optional(),
  window: z.strictObject({ within: durationSchema.optional(), since: durationSchema.optional() }).optional(),
});
/** A rule leaf with its clinical interpretation and source span. */
export type Atom = z.infer<typeof atomSchema>;

/** Boolean expressions supported by deterministic and model-assisted compilation. */
export type Expr =
  | { op: "AND" | "OR"; args: Expr[] }
  | { op: "NOT"; arg: Expr }
  | { op: "EXCEPT"; main: Expr; unless: Expr }
  | { op: "ATOM"; atom: Atom };

/** Runtime validation for a recursive rule expression. */
export const exprSchema: z.ZodType<Expr> = z.lazy(() =>
  z.discriminatedUnion("op", [
    z.strictObject({ op: z.enum(["AND", "OR"]), args: z.array(exprSchema).min(1) }),
    z.strictObject({ op: z.literal("NOT"), arg: exprSchema }),
    z.strictObject({ op: z.literal("EXCEPT"), main: exprSchema, unless: exprSchema }),
    z.strictObject({ op: z.literal("ATOM"), atom: atomSchema }),
  ]),
);

/** One compiled eligibility rule with source text and compiler provenance. */
export const compiledRuleSchema = z.strictObject({
  id: z.string(),
  trial: z.string(),
  kind: z.enum(["inc", "exc"]),
  text: z.string(),
  root: exprSchema,
  compiler: z.enum(["deterministic", "model"]),
  provenance: z.strictObject({
    model: z.string().optional(),
    promptHash: z.string().optional(),
    date: z.string().optional(),
    validator: z.enum(["pass", "fallback"]),
  }),
});
/** A compiled rule attached to its ClinicalTrials.gov record. */
export type CompiledRule = z.infer<typeof compiledRuleSchema>;

/** A concept assertion grounded in a note and optionally dated or measured. */
export const factSchema = z.strictObject({
  concept: z.string(),
  certainty: certaintySchema,
  span: z.string(),
  when: z.strictObject({ at: z.iso.date().optional(), agoDays: z.number().optional() }).optional(),
  value: z.strictObject({ v: z.number(), unit: z.string() }).optional(),
});
/** A normalized patient fact. */
export type Fact = z.infer<typeof factSchema>;

/** The facts and demographics of a patient at an explicit reference date. */
export const patientGraphSchema = z.strictObject({
  id: z.string(),
  age: z.number().optional(),
  sex: z.enum(["male", "female"]).optional(),
  refDate: z.iso.date(),
  facts: z.array(factSchema),
});
/** The patient record used by the evaluator. */
export type PatientGraph = z.infer<typeof patientGraphSchema>;

/** A fact, path and plain-language reason supporting an atomic result. */
export const proofSchema = z.strictObject({
  atom: atomSchema,
  // The atom's truth. NOT, AND, OR and EXCEPT affect the enclosing rule value only.
  value: triSchema,
  fact: factSchema.optional(),
  path: z.array(z.string()).optional(),
  reason: z.string(),
});
/** Evidence for the atom's truth before Boolean operators affect the rule value. */
export type Proof = z.infer<typeof proofSchema>;

const demographicResult = { value: triSchema, reason: z.string() };
/** Verbatim registry metadata interpreted as a separate three-valued requirement. */
export const demographicEvidenceSchema = z.discriminatedUnion("constraint", [
  z.strictObject({ constraint: z.literal("minimum_age"), required: z.number(), ...demographicResult }),
  z.strictObject({ constraint: z.literal("maximum_age"), required: z.number(), ...demographicResult }),
  z.strictObject({ constraint: z.literal("sex"), required: z.enum(["female", "male"]), ...demographicResult }),
]);
/** A registry age bound or sex restriction and its decision. */
export type DemographicEvidence = z.infer<typeof demographicEvidenceSchema>;

/** A trial verdict with the results of its individual rules. */
export const verdictSchema = z.strictObject({
  trial: z.string(),
  state: z.enum(["eligible", "ruled_out", "needs_checking"]),
  demographics: z.array(demographicEvidenceSchema).optional(),
  rules: z.array(
    z.strictObject({
      rule: z.string(),
      value: triSchema,
      proof: proofSchema,
      alternatives: z.array(proofSchema).optional(),
    }),
  ),
});
/** The evaluated eligibility state of one trial. */
export type Verdict = z.infer<typeof verdictSchema>;

/** A question, test or wait that can resolve one eligibility atom. */
export const stepSchema = z.strictObject({
  kind: z.enum(["test", "question", "wait"]),
  atom: atomSchema,
  until: z.iso.date().optional(),
  text: z.string(),
});
/** One step toward meeting a trial's rules. */
export type Step = z.infer<typeof stepSchema>;

/** A sequence of steps and the trials it would open. */
export const routeSchema = z.strictObject({ steps: z.array(stepSchema), opens: z.array(z.string()) });
/** A route to eligibility. */
export type Route = z.infer<typeof routeSchema>;

/** A claim checked against graph evidence and an optional rule. */
export const claimCheckSchema = z.strictObject({
  claim: z.strictObject({
    trial: z.string().optional(),
    says: z.enum(["eligible", "not_eligible", "fact"]),
    text: z.string(),
  }),
  result: z.enum(["verified", "contradicted", "unverifiable"]),
  proof: proofSchema.optional(),
  demographic: demographicEvidenceSchema.optional(),
  rule: z.string().optional(),
});
/** The checked result of a claim about a trial or patient fact. */
export type ClaimCheck = z.infer<typeof claimCheckSchema>;
