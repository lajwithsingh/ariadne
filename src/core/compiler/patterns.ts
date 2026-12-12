/** Verbatim eligibility patterns shared by the compiler and patient timeline reader. */
import type { Atom, Fact } from "../contracts.js";
import { durationNumberPattern, durationUnitPattern, parseDuration } from "../temporal.js";
import { normalizeRuleUnit } from "../units.js";

const within = new RegExp(
  "\\b(?:within(?: the (?:past|last))?|in the (?:past|last))\\s+(" +
    durationNumberPattern +
    ")\\s+(" +
    durationUnitPattern +
    ")\\b",
  "i",
);
const since = new RegExp(
  "\\b(?:at least|a minimum of)\\s+(" + durationNumberPattern + ")\\s+(" + durationUnitPattern + ")\\s+since\\b",
  "i",
);

/** Identify recency and minimum elapsed-time windows in one criterion clause. */
export function parseRuleWindow(text: string): Atom["window"] {
  const recent = within.exec(text);
  const elapsed = since.exec(text);
  const recentWindow = recent && parseDuration(recent[1], recent[2]);
  const elapsedWindow = elapsed && parseDuration(elapsed[1], elapsed[2]);
  if (!recentWindow && !elapsedWindow) return;
  return { ...(recentWindow && { within: recentWindow }), ...(elapsedWindow && { since: elapsedWindow }) };
}

const bloodPressure = "D001794";
const measures = [
  { name: /\b(?:creatinine clearance|CrCl)\b/i },
  { name: /\b(?:serum )?creatinine\b/i, concept: "D003404" },
  { name: /\b(?:total |direct |serum )?bilirubin\b/i, concept: "D001663" },
  { name: /\b(?:ALT|SGPT|alanine (?:amino)?transaminase|alanine aminotransferase)\b/i, concept: "D000410" },
  { name: /\b(?:AST|SGOT|aspartate (?:aminotransferases?|transaminase))\b/i, concept: "D001219" },
  { name: /\b(?:platelet count|platelets?)\b/i, concept: "D010976" },
  { name: /\b(?:absolute neutrophil count|neutrophil count|ANC)\b/i, concept: "D009504" },
  { name: /\b(?:hemoglobin|haemoglobin|Hgb|Hb)\b/i, concept: "D006454" },
  { name: /\b(?:eGFR|GFR|(?:estimated )?glomerular filtration rate)\b/i, concept: "D005919" },
  { name: /\b(?:BMI|body mass index)\b/i, concept: "D015992", unit: "kg/m²" },
  { name: /\b(?:systolic (?:blood pressure|BP)|SBP)\b/i, concept: bloodPressure, unit: "mmHg systolic" },
  { name: /\b(?:diastolic (?:blood pressure|BP)|DBP)\b/i, concept: bloodPressure, unit: "mmHg diastolic" },
  { name: /\b(?:blood pressure|BP)\b/i, concept: bloodPressure },
  { name: /\b(?:QTc|corrected QT interval)\b/i },
  { name: /\b(?:glycated hemoglobin|HbA1c|A1c)\b/i, concept: "D006442" },
  { name: /\b(?:LVEF|left ventricular ejection fraction|ventricular ejection fraction)\b/i, concept: "D013318" },
  { name: /\b(?:ECOG(?:\s+(?:performance status|PS|score))?|Zubrod(?: performance status)?)\b/i, unit: "ECOG" },
  { name: /\b(?:Karnofsky(?: performance status| score)?)\b/i, concept: "D017567", unit: "KPS" },
] as const;

/** MeSH concepts used as named numerical measurements in eligibility and notes. */
export const measurementConcepts = new Set(
  measures.flatMap((definition) => ("concept" in definition ? [definition.concept] : [])),
);

/** Locate a supported named measurement and its reference concept or scale. */
export function findMeasurement(
  text: string,
  preferEarliest = false,
): { mention: string; end: number; concept?: string; unit?: string } | undefined {
  let first: { mention: string; end: number; concept?: string; unit?: string } | undefined;
  for (const definition of measures) {
    const match = definition.name.exec(text);
    if (!match || (first && match.index >= first.end - first.mention.length)) continue;
    first = {
      mention: match[0],
      end: match.index + match[0].length,
      concept: "concept" in definition ? definition.concept : undefined,
      unit: "unit" in definition ? definition.unit : undefined,
    };
    if (!preferEarliest) return first;
  }
  return first;
}

const comparisonWords: Readonly<Record<string, "<" | "<=" | ">" | ">=" | "=">> = {
  "<": "<",
  "<=": "<=",
  "=<": "<=",
  "≤": "<=",
  "less than": "<",
  below: "<",
  under: "<",
  "lower than": "<",
  "less than or equal to": "<=",
  "at most": "<=",
  "no more than": "<=",
  ">": ">",
  ">=": ">=",
  "=>": ">=",
  "≥": ">=",
  "greater than": ">",
  above: ">",
  over: ">",
  "more than": ">",
  "higher than": ">",
  "greater than or equal to": ">=",
  "at least": ">=",
  "no less than": ">=",
  "=": "=",
  "equal to": "=",
};
const comparator = Object.keys(comparisonWords)
  .sort((a, b) => b.length - a.length)
  .join("|");
const decimal = String.raw`-?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?!\d|[.,]\d)`;
const units = String.raw`(?:mL\s*\/\s*min(?:\s*\/\s*1\.73\s*m[²2])?|kg\s*\/\s*m[²2]|(?:[x×]\s*)?10\s*(?:\^\s*9|⁹)\s*\/\s*L|(?:[x×]\s*)?10\s*(?:\^\s*3|³)\s*\/\s*[µμu]L|(?:cells\s*)?\/\s*(?:[µμu]L|mm[³3])|(?:mg|g)\s*\/\s*dL|(?:[µμu]mol|mmol|mg|g|IU|U)\s*\/\s*L|ng\s*\/\s*mL|mm\s*Hg|milliseconds|msec|ms|(?:[x×]\s*)?ULN|years?|yrs?|months?|weeks?|days?|%)(?![A-Za-z0-9])`;
const range = new RegExp(
  `^(?:between\\s+)?(${decimal})\\s*(?:[-–—]|to\\b|and\\b|or\\b)\\s*(${decimal})\\s*(${units})?`,
  "i",
);
const compared = new RegExp(`^(${comparator})\\s*(${decimal})\\s*(${units})?`, "i");
const exact = new RegExp(`^(${decimal})\\s*(${units})?`, "i");
const introductions = /^(?:[\s:()]+|(?:\b(?:levels?|of|is|was|must be|should be)\b))+/i;
const ageIntroduction = /\b(?:age(?:d)?|ages)\s*/i;
const pressurePair = new RegExp(
  `^(?:=\\s*)?(${decimal})\\s*/\\s*(${decimal})(?:\\s*(mm\\s*Hg)\\b)?(?=$|[\\s,.;)])`,
  "i",
);
const pressureReadingTail = /^(?:$|[,.;:)]|(?:and|but|or|with|was|were|is|at|on|today|yesterday|this|last|pulse)\b)/i;
const valueText = (text: string, start: number) => text.slice(start).trimStart().replace(introductions, "");
const amount = (raw: string) => Number(raw.replaceAll(",", ""));
const numericLimit = new RegExp(
  `(?:^|[^\\p{L}\\p{N}_])(?:${comparator}|between|within|up to)\\s*(?:(?:grade|stage|class)\\s+)?${decimal}`,
  "iu",
);
const numericListTail = new RegExp(`^\\s*(?:,\\s*(?:(?:or|and)\\s+)?|/)${decimal}`, "i");

/** Identify constraints that cannot safely be evaluated as concept presence. */
export function hasUnreadNumericLimit(atom: Atom): boolean {
  return !atom.value && (atom.kind === "measurement" || (!atom.window && numericLimit.test(atom.span)));
}

const numericList = new RegExp(`^${decimal}\\s*,\\s*(?:(?:or|and)\\s+)?${decimal}`, "i");
const inclusiveSuffix = /^\s*or\s+(more|above|higher|greater|less|below|lower|fewer)\b/i;
const higherSuffix = /^(?:more|above|higher|greater)$/i;

const groundingComparisons: Record<string, NonNullable<Atom["value"]>["cmp"]> = {
  ...comparisonWords,
  "no greater than": "<=",
  "not more than": "<=",
  "not greater than": "<=",
  "not less than": ">=",
  "no lower than": ">=",
  "at or below": "<=",
  "at or above": ">=",
  "not >": "<=",
  "not <": ">=",
  "not >=": "<",
  "not <=": ">",
  "not ≥": "<",
  "not ≤": ">",
  equals: "=",
};
const groundingComparator = Object.keys(groundingComparisons)
  .sort((a, b) => b.length - a.length)
  .map((phrase) => phrase.replaceAll(" ", "\\s+"))
  .join("|");
const groundingCompared = new RegExp("^(" + groundingComparator + ")\\s*(" + decimal + ")\\s*(" + units + ")?", "i");
const groundingRange = new RegExp(
  "^(?:(between\\s+))?(" + decimal + ")\\s*([-–—]|to\\b|and\\b)\\s*(" + decimal + ")\\s*(" + units + ")?",
  "i",
);
const groundingAnchor = new RegExp(
  "(?<![<>=≤≥])[<>=≤≥]|(?<![\\p{L}\\p{N}_.+/<>=≤≥-])(?:between\\b|(?:" +
    groundingComparator +
    ")(?![\\p{L}_])|(?=" +
    decimal +
    "))",
  "giu",
);
const withinGrounding = new RegExp(
  "\\b(?:within|during)\\s+(?:the\\s+)?(?:previous\\s+|preceding\\s+|past\\s+|last\\s+)?(" +
    durationNumberPattern +
    ")\\s+(" +
    durationUnitPattern +
    ")\\b",
  "gi",
);
const sinceGrounding = new RegExp(
  "\\b(?:at least|a minimum of|no less than)\\s+(" +
    durationNumberPattern +
    ")\\s+(" +
    durationUnitPattern +
    ")\\s+(?:after|following|since)\\b",
  "gi",
);

/** Verify a model's literal comparison against the numbers, operator and unit in its quote. */
export function groundedValue(span: string, value: NonNullable<Atom["value"]>): string | undefined {
  const unit = normalizeRuleUnit(value.unit);
  if (!unit || (value.cmp === "between" ? value.v2 === undefined || value.v2 < value.v : value.v2 !== undefined))
    return;
  const measurement = findMeasurement(span);
  const fixed = measurement?.unit;
  const age = ageIntroduction.exec(span);
  const measureEnd = measurement?.end ?? (age && age.index + age[0].length);
  const exactStart = measureEnd === null ? -1 : span.length - valueText(span, measureEnd).length;
  const writtenUnit = (source: string | undefined, tail: string) => {
    if (!source) {
      const explicitScale = /^\s*(ECOG|KPS)\b/i.exec(tail)?.[1];
      if (explicitScale) return normalizeRuleUnit(explicitScale);
      return /^\s*(?:[,.;)]|(?:or|and|at|for|with)\b|$)/i.test(tail) ? fixed : undefined;
    }
    const written = normalizeRuleUnit(source);
    return written === "mmHg" && fixed?.startsWith("mmHg ") ? fixed : written;
  };
  // Scan complete expressions so “no more than 5” cannot separately ground “more than 5” or “= 5”.
  const anchors = new RegExp(groundingAnchor);
  let comparisons = 0;
  let grounded: string | undefined;
  for (let anchor = anchors.exec(span); anchor; anchor = anchors.exec(span)) {
    const tail = span.slice(anchor.index);
    const comparison = groundingCompared.exec(tail);
    const bounds = !comparison && groundingRange.exec(tail);
    const bounded = bounds && (bounds[1] || bounds[3].toLowerCase() !== "and") ? bounds : undefined;
    const equal = !comparison && !bounded && exact.exec(tail);
    const match = comparison || bounded || equal;
    if (!match) {
      anchors.lastIndex = Math.max(anchors.lastIndex, anchor.index + 1);
      continue;
    }
    anchors.lastIndex = anchor.index + match[0].length;
    const rest = tail.slice(match[0].length);
    const suffix = equal && inclusiveSuffix.exec(rest);
    if (equal && !suffix && anchor.index !== exactStart) continue;
    if (++comparisons > 1) return;
    if (numericListTail.test(rest)) continue;
    const op = comparison
      ? groundingComparisons[comparison[1].toLowerCase().replace(/\s+/g, " ")]
      : bounded
        ? "between"
        : suffix
          ? higherSuffix.test(suffix[1])
            ? ">="
            : "<="
          : "=";
    if (op !== value.cmp) continue;
    if (fixed && unit !== fixed) continue;
    if (writtenUnit(bounded ? bounded[5] : equal ? equal[2] : match[3], rest) !== unit) continue;
    if (amount(equal ? equal[1] : match[2]) !== value.v) continue;
    if (!bounded || amount(bounded[4]) === value.v2) grounded = unit;
  }
  return grounded;
}

/** Verify quoted duration quantities, units and the direction of the time window. */
export function groundedWindow(span: string, window: NonNullable<Atom["window"]>): boolean {
  if (!window.within && !window.since) return false;
  const parsed = parseRuleWindow(span);
  return (["within", "since"] as const).every((kind) => {
    const expected = window[kind];
    if (!expected) return true;
    const same = (duration: ReturnType<typeof parseDuration>) =>
      duration?.n === expected.n && duration.unit === expected.unit;
    const pattern = kind === "within" ? withinGrounding : sinceGrounding;
    return same(parsed?.[kind]) || [...span.matchAll(pattern)].some((match) => same(parseDuration(match[1], match[2])));
  });
}

/** Parse a comparison or a bounded range after a measurement or age label. */
export function parseRuleValue(text: string, measurement = findMeasurement(text)): Atom["value"] {
  const age = ageIntroduction.exec(text);
  const start = measurement?.end ?? (age ? age.index + age[0].length : 0);
  const rest = valueText(text, start);
  if (numericList.test(rest)) return;
  const fixedUnit = measurement?.unit;
  const normalizeUnit = (value: string | undefined) => {
    if (!value) return fixedUnit?.startsWith("mmHg ") ? undefined : fixedUnit;
    const unit = normalizeRuleUnit(value);
    if (unit === "mmHg" && fixedUnit?.startsWith("mmHg ")) return fixedUnit;
    return fixedUnit && unit !== fixedUnit ? undefined : unit;
  };
  const bounded = range.exec(rest);
  if (bounded && (measurement || age)) {
    const v = amount(bounded[1]);
    const v2 = amount(bounded[2]);
    const unit = normalizeUnit(bounded[3]);
    if (unit && v <= v2) return { cmp: "between", v, v2, unit };
    return;
  }
  const comparison = compared.exec(rest);
  if (comparison) {
    const unit = normalizeUnit(comparison[3]);
    if (unit && !numericListTail.test(rest.slice(comparison[0].length)))
      return { cmp: comparisonWords[comparison[1].toLowerCase()], v: amount(comparison[2]), unit };
    return;
  }
  const equal = exact.exec(rest);
  if (equal && (measurement || age)) {
    const unit = normalizeUnit(equal[2]);
    const tail = rest.slice(equal[0].length);
    const suffix = inclusiveSuffix.exec(tail);
    if (unit && !numericListTail.test(tail)) {
      const cmp = suffix ? (higherSuffix.test(suffix[1]) ? ">=" : "<=") : "=";
      return { cmp, v: amount(equal[1]), unit };
    }
  }
}

/** Read documented scalar measurements or the two distinct components of a blood pressure reading. */
export function readMeasuredValues(
  text: string,
  measurement: NonNullable<ReturnType<typeof findMeasurement>>,
): NonNullable<Fact["value"]>[] {
  if (measurement.concept === bloodPressure && !measurement.unit) {
    const reading = valueText(text, measurement.end);
    const pair = pressurePair.exec(reading);
    if (pair) {
      const systolic = amount(pair[1]);
      const diastolic = amount(pair[2]);
      if (!Number.isFinite(systolic) || !Number.isFinite(diastolic)) return [];
      if (
        !pair[3] &&
        (systolic < 50 ||
          systolic > 300 ||
          diastolic < 30 ||
          diastolic > 200 ||
          systolic <= diastolic ||
          !pressureReadingTail.test(reading.slice(pair[0].length).trimStart()))
      )
        return [];
      return [
        { v: systolic, unit: "mmHg systolic" },
        { v: diastolic, unit: "mmHg diastolic" },
      ];
    }
  }
  const value = parseRuleValue(text, measurement);
  return value?.cmp === "=" && Number.isFinite(value.v) ? [{ v: value.v, unit: value.unit }] : [];
}
