/** Compile trial criteria into source-grounded Boolean eligibility rules. */
import type { Atom, CompiledRule, Expr } from "../contracts.js";
import { inBranches, type MeshGraph } from "../mesh.js";
import { isNegated, ruleQualifiers, specializedQualifierSpans, type PhraseDict } from "../text.js";
import type { Trial } from "../trials.js";
import { singleSexRequirement } from "../demographics.js";
import { findMeasurement, parseRuleValue, parseRuleWindow } from "./patterns.js";

const negation =
  /^(?:no\s+(?!(?:more|less)\s+than\b)(?:(?:evidence|signs|history)\s+of\s+)?|without\s+|absence of\s+|negative for\s+|(?:(?:has|have)\s+)?never\s+(?:(?:been\s+)?diagnosed\s+with\s+)?|(?:must |should )?not\s+(?!only\b)(?:(?:have|be)\s+)?|(?:is|are)\s+not\s+)/i;
const separator =
  /\(|\)|;|\band\/or\b|\bor\b(?!\s+(?:equal\s+to|more\b|less\b|above\b|below\b|higher\b|greater\b|lower\b|fewer\b))|\band\b|\bunless\b|\bother than\b|\bexcept(?:\s+(?:for|if))?\b/gi;

const relationalScope =
  /\b(?:for (?:the )?treatment of|(?:therap(?:y|ies)|treatment|chemotherapy|radiotherapy|irradiation|surgery)\s+(?:of|for|to|against)|treated\s+(?:with|for)|after (?:completion|initiation|starting|finishing)|before (?:completion|initiation|starting|finishing)|at (?:the )?same site|(?:e\.g\.|including|such as)\s+|excluding\s+)\b/i;
const incompleteScope =
  /\b(?:eligible for|(?:drugs?|medications?|treatments?) listed|only\b[^.;]+\bwithout|(?:with|without) (?:clinical )?symptoms)\b/i;
const treatmentListScope = /\b(?:therapy|treatment|chemotherapy)\b[^.;]*,.*\b(?:and(?:\/or)?|or)\b[^.;]*\bfor\b/i;
const reproductiveState =
  /\b(?:pregnan(?:t|cy)|breast[- ]?feed(?:ing)?|lactat(?:ion|ing)|(?:pre|peri|post)[- ]?menopausal)\b/gi;

function unresolved(span: string): Expr {
  // A concept-free observation cannot be satisfied with a bare diagnosis or a partial denial.
  return { op: "ATOM", atom: { kind: "observation", span, unresolvedScope: true } };
}

interface Connector {
  op: "AND" | "OR" | "EXCEPT";
  start: number;
  end: number;
}

function connectors(text: string, dict: PhraseDict): Connector[] {
  const out: Connector[] = [];
  let mentions: ReturnType<PhraseDict["match"]> | undefined;
  let qualifications: ReturnType<typeof specializedQualifierSpans> | undefined;
  let depth = 0;
  for (const match of text.matchAll(separator)) {
    const term = match[0].toLowerCase();
    const start = match.index;
    const end = start + match[0].length;
    if (term === "(") depth++;
    else if (term === ")") depth--;
    else if (depth === 0) {
      const op = term === ";" || term === "and" ? "AND" : term === "or" || term === "and/or" ? "OR" : "EXCEPT";
      if (term !== ";" && op !== "EXCEPT") {
        mentions ??= dict.match(text);
        if (mentions.some((span) => span.start < start && span.end > end)) continue;
        qualifications ??= specializedQualifierSpans(text);
        if (qualifications.some((span) => span.start < start && span.end > end)) continue;
      }
      // An ordinal range such as "ECOG 0 or 1" belongs to one measurement.
      if (
        op !== "EXCEPT" &&
        /\d\s*$/.test(text.slice(0, start)) &&
        /^\s*\d/.test(text.slice(end)) &&
        parseRuleValue(text)?.cmp === "between"
      )
        continue;
      if (text.slice(0, start).trim() && text.slice(end).trim()) out.push({ op, start, end });
    }
  }
  return out;
}

function grouped(text: string): boolean {
  if (!(text.startsWith("(") && text.endsWith(")"))) return false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")" && --depth === 0) return i === text.length - 1;
  }
  return false;
}

function enumeratedConcepts(text: string, dict: PhraseDict): { op: "AND" | "OR"; parts: string[] } | undefined {
  const ending = /,\s*(and\/or|and|or)\s+([^,;]+)$/i.exec(text);
  if (!ending) return;
  const parts = text
    .slice(0, ending.index)
    .split(",")
    .concat(ending[2])
    .map((part) => part.trim());
  if (parts.length < 3) return;
  const exact = parts.every((part) => {
    const match = dict.match(part);
    return (
      match.length === 1 &&
      match[0].ids.length === 1 &&
      match[0].start === 0 &&
      /^[.!]?$/.test(part.slice(match[0].end))
    );
  });
  if (exact) return { op: ending[1].toLowerCase() === "and" ? "AND" : "OR", parts };
}

/** Yield each atom with its polarity after applying negation and exception scope. */
export function* expressionAtoms(expr: Expr, negated = false): Generator<{ atom: Atom; negated: boolean }> {
  switch (expr.op) {
    case "ATOM":
      yield { atom: expr.atom, negated };
      break;
    case "NOT":
      yield* expressionAtoms(expr.arg, !negated);
      break;
    case "EXCEPT":
      yield* expressionAtoms(expr.main, negated);
      yield* expressionAtoms(expr.unless, !negated);
      break;
    case "AND":
    case "OR":
      for (const arg of expr.args) yield* expressionAtoms(arg, negated);
      break;
  }
}

/** Prepare a deterministic compiler that reuses one MeSH dictionary across trials. */
export function createDeterministicCompiler(
  mesh: Pick<MeshGraph, "concepts" | "dict" | "drugClasses">,
): (trial: Pick<Trial, "id" | "criteria">) => CompiledRule[] {
  const drugIds = new Set(mesh.drugClasses.flatMap(({ from, to }) => [from, to]));
  const kinds = new Map<string, Atom["kind"]>();
  for (const concept of mesh.concepts) {
    let kind: Atom["kind"] = "observation";
    if (inBranches(concept.trees, ["C", "F03", "G08.686.784.769"])) kind = "condition";
    else if (drugIds.has(concept.ui) || concept.ui.startsWith("C") || inBranches(concept.trees, ["D27.505"]))
      kind = "drug";
    else if (inBranches(concept.trees, ["E01", "E02", "E04", "E07"])) kind = "procedure";
    kinds.set(concept.ui, kind);
  }

  const atom = (span: string): Expr => {
    const measurement = findMeasurement(span);
    const value = parseRuleValue(span, measurement);
    const window = parseRuleWindow(span);
    const qualifiersWithOffsets = specializedQualifierSpans(span);
    const qualifiers = ruleQualifiers(span, qualifiersWithOffsets);
    const matches = mesh.dict.match(span);
    const clinicalMatches = matches.filter(
      ({ ids, start, end }) =>
        ids.some((id) => kinds.get(id) !== "observation") &&
        !qualifiersWithOffsets.some((scope) => scope.start <= start && scope.end >= end),
    );
    const twoClinicalFindings = clinicalMatches.some(({ ids }, i) =>
      clinicalMatches.slice(i + 1).some((other) => !ids.some((id) => other.ids.includes(id))),
    );
    const treatmentHistory =
      /\b(?:previous|prior|concurrent|ongoing|last|past)\b/i.test(span) &&
      /\b(?:therapy|treatment|chemotherapy|radiotherapy|irradiation|surgery)\b/i.test(span);
    if (
      (twoClinicalFindings && !measurement) ||
      [...span.matchAll(reproductiveState)].length > 1 ||
      (treatmentHistory &&
        !clinicalMatches.some(({ ids }) => ids.some((id) => ["drug", "procedure"].includes(kinds.get(id) ?? ""))))
    )
      return unresolved(span);
    const match = matches.find(({ ids }) => ids.some((id) => kinds.get(id) !== "observation")) ?? matches[0];
    const matchId = match?.ids.length === 1 ? match.ids[0] : undefined;
    const concept = measurement ? measurement.concept : matchId;
    let kind: Atom["kind"] = concept ? (kinds.get(concept) ?? "observation") : "observation";
    if (/\b(?:aged?|ages)\b/i.test(span) && value && /^(?:year|month|week|day)$/.test(value.unit)) kind = "age";
    else if (measurement || (value && !/^(?:year|month|week|day)$/.test(value.unit))) kind = "measurement";
    else if (singleSexRequirement(span)) kind = "sex";
    const leaf: Expr = {
      op: "ATOM",
      atom: {
        kind,
        span,
        ...(concept && { concept }),
        ...(qualifiers.length && { qualifier: qualifiers }),
        ...(value && { value }),
        ...(window && { window }),
      },
    };
    return match && !value && isNegated(span, match.tokenIndex, match.tokenEnd) ? { op: "NOT", arg: leaf } : leaf;
  };

  const parse = (text: string): Expr => {
    if (grouped(text) && text.slice(1, -1).trim()) return parse(text.slice(1, -1).trim());
    if (relationalScope.test(text) || incompleteScope.test(text) || treatmentListScope.test(text))
      return unresolved(text);
    const list = enumeratedConcepts(text, mesh.dict);
    if (list) return { op: list.op, args: list.parts.map(atom) };
    const breaks = connectors(text, mesh.dict);
    const leading = negation.exec(text)?.[0];
    const exception = breaks.find(({ op }) => op === "EXCEPT");
    const trimNegation = leading && text.slice(leading.length).trim();
    if (trimNegation && (exception || !breaks.some(({ op }) => op === "AND"))) {
      return { op: "NOT", arg: parse(trimNegation) };
    }
    if (exception)
      return {
        op: "EXCEPT",
        main: parse(text.slice(0, exception.start).trim()),
        unless: parse(text.slice(exception.end).trim()),
      };
    const op = breaks.some((part) => part.op === "OR") ? "OR" : "AND";
    const parts = breaks.filter((part) => part.op === op);
    if (!parts.length) return atom(text);
    const args: Expr[] = [];
    let start = 0;
    for (const part of parts) {
      const clause = text.slice(start, part.start).trim();
      if (clause) args.push(parse(clause));
      start = part.end;
    }
    const last = text.slice(start).trim();
    if (last) args.push(parse(last));
    return args.length > 1 ? { op, args } : (args[0] ?? atom(text));
  };

  return (trial) =>
    trial.criteria.map(({ kind, text }, index) => ({
      id: `${trial.id}#${index + 1}`,
      trial: trial.id,
      kind,
      text,
      root: text.trim() ? parse(text.trim()) : atom(text),
      compiler: "deterministic",
      provenance: { validator: "pass" },
    }));
}
