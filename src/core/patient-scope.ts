/** Assertion cues for the clause containing a mention in a clinical note. */
import { tokens } from "./text.js";

const newAssertion =
  /\b(?:has|takes|uses|was diagnosed with|underwent|received|performed|started|measured|reports|endorses)\b/i;
const newSubject = /,\s+(?:the patient|he|she|they)\s+|\band\s+(?=(?:he|she|they|the patient)\s)/i;
const plannedBefore =
  /\b(?:will|would|should|to be|is to|plan(?:s|ned)?|consider(?:s|ing)?|discussed|candidate for|recommend(?:s|ed)?|transferred\b[^.;]*\bfor|awaits?|schedul(?:ed|ing))\b/i;
const plannedAfter =
  /^\s*(?:(?:,\s*|\band\b|\bor\b)[\w -]+?)*\s+(?:(?:is|are|was|were)\s+(?:planned|scheduled|recommended|considered|discussed)|(?:will|would|should|to be)\s+(?:be\s+)?(?:start\w*|beg[ui]n\w*|administer\w*|receiv\w*|give\w*|given|perform\w*|undergo\w*|schedul\w*))/i;
const futureAction = /\b(?:will|would|should|to be)\s+(?:be\s+)?(?:started|given|administered|received|performed)\b/i;
const susceptibility = /\b(?:susceptib\w*|sensitiv\w*|resistan\w*|intermediate)\s+(?:in vitro\s+)?(?:to|against)\b/i;
const labContext =
  /\b(?:labs?|laboratory results?|serum|plasma|levels?|concentrations?|electrolytes|blood work|chemistry|assays?)\b/i;
const administration =
  /\b(?:takes?|taking|receiv\w*|given|administer\w*|prescrib\w*|started|infusion of|treated with|on)\b/i;

/** Text around a mention restricted to its predicate and nearest assertion cue. */
export function assertionFrame(before: string, after: string) {
  return { cue: before.split(newAssertion).at(-1) ?? "", predicate: before.split(newSubject).at(-1) ?? "", after };
}

type Frame = ReturnType<typeof assertionFrame>;

/** Determine whether treatment or a procedure belongs to a plan. */
export function isPlanned(frame: Frame, planSection: boolean): boolean {
  return (
    planSection || plannedBefore.test(frame.cue) || futureAction.test(frame.predicate) || plannedAfter.test(frame.after)
  );
}

/** Recognize an assay of resistance or susceptibility. */
export function isSusceptibility(frame: Frame): boolean {
  return (
    susceptibility.test(frame.cue) ||
    /^\s*(?:susceptibility|resistance|sensitivity)\s+(?:testing|results?)/i.test(frame.after)
  );
}

/** Recognize a laboratory context even when a value is absent. */
export function isLaboratory(frame: Frame): boolean {
  return labContext.test(frame.predicate) || /^\s*(?:level|concentration|assay|was measured)\b/i.test(frame.after);
}

/** Recognize a positive administration cue in the mention's predicate. */
export function isAdministered(frame: Frame): boolean {
  return administration.test(frame.predicate);
}

/** Recognize a numeric goal, as distinct from an observation in the note. */
export function isMeasurementTarget(frame: Frame): boolean {
  return /\b(?:target(?:ing)?|goal(?:s)?|aim(?:ing)? for|desired|maintain)\b/i.test(frame.cue);
}

/** Identify a dated treatment whose wording indicates ongoing care or onset. */
export function isOngoingTreatment(frame: Frame): boolean {
  return (
    /\b(?:started|began|currently|ongoing|still (?:receiving|on)|undergoing|has been on)\b/i.test(frame.predicate) ||
    /^\s+(?:since\b|that began\b)|\band (?:is |was )?still receiving it\b/i.test(frame.after)
  );
}

/** Identify completed treatment even when its descriptor also denotes ongoing care. */
export function isCompletedTreatment(frame: Frame): boolean {
  return (
    /\b(?:underwent|had|received|completed)\b/i.test(frame.predicate) ||
    /^\s+(?:was |were )?(?:completed|performed|finished)\b/i.test(frame.after)
  );
}

const relative =
  "family|mother|father|sister|brother|parents?|siblings?|aunt|uncle|grandmother|grandfather|cousin|daughter|son|maternal|paternal|partner|spouse|husband|wife";
const relatives = new Set(relative.split("|").concat("parent", "parents", "sibling", "siblings"));
const suffixRelative = new RegExp(
  `^\\s+(?:in|of)\\s+(?:(?:the patient's|his|her|their|a|the)\\s+)?(?:${relative})\\b`,
  "i",
);
const event =
  /\b(?:death|diagnosis|hospitalization|admission|surgery|operation|birth|illness|injury|miscarriage|loss)\b/i;

/** Recognize a mention whose subject or event owner is a relative or partner. */
export function concernsRelative(before: string, mention: string, after: string, familySection: boolean): boolean {
  const words = tokens(before).map(({ text }) => text.replace(/'s$/, ""));
  const relativeIndex = words.map((word) => relatives.has(word)).lastIndexOf(true);
  const patientIndex = words.map((word) => word === "patient" || word === "subject").lastIndexOf(true);
  if (relativeIndex > patientIndex || (familySection && patientIndex < 0)) return true;
  return suffixRelative.test(after) && (/^\s+in\b/i.test(after) || event.test(mention));
}

/** Recognize speculative rather than asserted findings in a clause. */
export function isUncertain(frame: Frame): boolean {
  return (
    /\b(?:possible|possibly|suspected|suspect|concern for|may have|might have|rule out|question of|likely|probably|thought to be|felt to have|presumptive)\b/i.test(
      frame.cue.split(",").at(-1) ?? "",
    ) || /^\s*(?:(?:stage|grade|type)\s+[\w-]+\s*)?\?/i.test(frame.after)
  );
}
