/**
 * Patient notes (TREC topics, or a note a user pastes) -> age, sex and the
 * MeSH concepts the note asserts, denies, or attributes to family members.
 */
import { findMeasurement, measurementConcepts, readMeasuredValues } from "./compiler/patterns.js";
import { patientGraphSchema, type Certainty, type Fact, type PatientGraph } from "./contracts.js";
import { CLINICAL_COMPOUNDS, inBranches, MONOSACCHARIDE_BRANCH, type MeshGraph } from "./mesh.js";
import {
  assertionFrame,
  concernsRelative,
  isAdministered,
  isCompletedTreatment,
  isLaboratory,
  isMeasurementTarget,
  isOngoingTreatment,
  isPlanned,
  isSusceptibility,
  isUncertain,
} from "./patient-scope.js";
import readerStopwords from "./reader-stopwords-2021.json" with { type: "json" };
import { mentionTime } from "./temporal.js";
import { isNegated, normalize, sentences, stem, tokens } from "./text.js";
import { parseAge } from "./trials.js";

/** Explicit reference date for the shipped NIST case examples. */
export const SNAPSHOT_REFERENCE_DATE = "2021-04-27";

export function parseTopics(xml: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  for (const m of xml.matchAll(/<topic\s+number="(\d+)"\s*>([\s\S]*?)<\/topic>/g)) {
    out.push({ id: m[1], text: m[2].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim() });
  }
  return out;
}

export function readAge(text: string): number | null {
  const head = text.slice(0, 400);
  const duration =
    /\b(\d{1,3}(?:\.\d+)?)[- ]+(year|yr|month|week|day)s?[- ]+old\b|\bage[d]?\s*:?\s*(\d{1,3}(?:\.\d+)?)[- ]+(year|yr|month|week|day)s?\b/i.exec(
      head,
    );
  if (duration) {
    const amount = duration[1] ?? duration[3];
    const unit = duration[2] ?? duration[4];
    return parseAge(`${amount} ${unit.toLowerCase() === "yr" ? "year" : unit}`);
  }
  const m = /(\d{1,3})\s*(?:yo|y\/o|y\.o\.)\b/i.exec(head) ?? /\bage[d]?\s*:?\s*(\d{1,3})\b/i.exec(head);
  return m ? Number(m[1]) : null;
}

function readSex(text: string): "male" | "female" | null {
  const t = ` ${text.toLowerCase()} `;
  const male = (t.match(/\b(man|male|boy|gentleman|he|his|him|mr)\b/g) ?? []).length;
  const female = (t.match(/\b(woman|female|girl|lady|she|her|hers|mrs|ms|pregnant)\b/g) ?? []).length;
  if (male === female) return null;
  return male > female ? "male" : "female";
}

// Dated acute events may be historical even when the note does not say they resolved.
const EPISODIC_CONCEPTS = new Set(["D009203", "D020521", "D012640", "D005334", "D002545"]);

/**
 * Clinical abbreviations -> MeSH headings. Matched case-sensitively, so "MI"
 * is myocardial infarction but "mi" in "mild" is not. Written against the
 * 2021 development topics only.
 */
const ABBREVIATIONS: Record<string, string> = {
  HTN: "Hypertension",
  HLD: "Hyperlipidemias",
  DM: "Diabetes Mellitus",
  T2DM: "Diabetes Mellitus, Type 2",
  DM2: "Diabetes Mellitus, Type 2",
  T1DM: "Diabetes Mellitus, Type 1",
  IDDM: "Diabetes Mellitus, Type 1",
  NIDDM: "Diabetes Mellitus, Type 2",
  CHF: "Heart Failure",
  HF: "Heart Failure",
  CAD: "Coronary Artery Disease",
  MI: "Myocardial Infarction",
  STEMI: "ST Elevation Myocardial Infarction",
  NSTEMI: "Non-ST Elevated Myocardial Infarction",
  COPD: "Pulmonary Disease, Chronic Obstructive",
  CKD: "Renal Insufficiency, Chronic",
  ESRD: "Kidney Failure, Chronic",
  AKI: "Acute Kidney Injury",
  AF: "Atrial Fibrillation",
  AFib: "Atrial Fibrillation",
  CVA: "Stroke",
  TIA: "Ischemic Attack, Transient",
  GERD: "Gastroesophageal Reflux",
  HIV: "HIV Infections",
  AIDS: "Acquired Immunodeficiency Syndrome",
  HCV: "Hepatitis C",
  HBV: "Hepatitis B",
  RA: "Arthritis, Rheumatoid",
  SLE: "Lupus Erythematosus, Systemic",
  UTI: "Urinary Tract Infections",
  DVT: "Venous Thrombosis",
  PE: "Pulmonary Embolism",
  BPH: "Prostatic Hyperplasia",
  OSA: "Sleep Apnea, Obstructive",
  MS: "Multiple Sclerosis",
  ALS: "Amyotrophic Lateral Sclerosis",
  ADHD: "Attention Deficit Disorder with Hyperactivity",
  PTSD: "Stress Disorders, Post-Traumatic",
  OCD: "Obsessive-Compulsive Disorder",
  MDD: "Depressive Disorder, Major",
  IBD: "Inflammatory Bowel Diseases",
  IBS: "Irritable Bowel Syndrome",
  NSCLC: "Carcinoma, Non-Small-Cell Lung",
  SCLC: "Small Cell Lung Carcinoma",
  HCC: "Carcinoma, Hepatocellular",
  CLL: "Leukemia, Lymphocytic, Chronic, B-Cell",
  CML: "Leukemia, Myelogenous, Chronic, BCR-ABL Positive",
  AML: "Leukemia, Myeloid, Acute",
  ALL: "Precursor Cell Lymphoblastic Leukemia-Lymphoma",
  NHL: "Lymphoma, Non-Hodgkin",
  PCOS: "Polycystic Ovary Syndrome",
  ARDS: "Respiratory Distress Syndrome",
  OA: "Osteoarthritis",
  TBI: "Brain Injuries, Traumatic",
  SAH: "Subarachnoid Hemorrhage",
  NAFLD: "Non-alcoholic Fatty Liver Disease",
  NASH: "Non-alcoholic Fatty Liver Disease",
  CF: "Cystic Fibrosis",
  SCD: "Anemia, Sickle Cell",
  PAD: "Peripheral Arterial Disease",
  BMI: "",
};

/** Resolve the shared case-sensitive clinical abbreviations against available MeSH names. */
export function abbreviationTerms(nameToUi: Map<string, string>): { re: RegExp; ui: string; abbr: string }[] {
  const out: { re: RegExp; ui: string; abbr: string }[] = [];
  for (const [abbr, heading] of Object.entries(ABBREVIATIONS)) {
    const ui = heading ? nameToUi.get(heading) : undefined;
    if (!ui) continue;
    out.push({ re: new RegExp(`(?<![A-Za-z0-9])${abbr}(?![A-Za-z0-9])`, "g"), ui, abbr });
  }
  return out;
}

type PatientMesh = Pick<MeshGraph, "dict" | "concepts" | "drugClasses">;
type LocatedMention = {
  concept: string;
  start: number;
  end: number;
  values?: NonNullable<Fact["value"]>[];
};

const ASSERTION_BRANCHES = [
  "C",
  "F03",
  "F01.145",
  "F01.470",
  "F01.658.293",
  "E02",
  "E04",
  "E07",
  "D27.505",
  "G08.686",
  "D01.268.380.400.500.496",
  "D04.210.500.812.768",
  "D06.472.931.812",
];
const OBSERVATION_BRANCHES = ["A", "E01", "E02.760.169.063", "D23.946"];
const SPECIFIC_FINDINGS = new Set(["D000071936"]); // Nipple Discharge is a bodily substance in MeSH.
const NON_ASSERTIONS = new Set(["D005215", "D010146"]); // Fasting and generic Pain.
const stopwords = new Set(readerStopwords.words.map(({ word }) => word));

function assertionVocabulary(mesh: PatientMesh) {
  const clinicalDrugs = new Set(mesh.drugClasses.map(({ from }) => from));
  const conceptsById = new Map(mesh.concepts.map((concept) => [concept.ui, concept]));
  const drugs = new Set(
    mesh.concepts
      .filter(({ ui, trees }) => ui.startsWith("C") || clinicalDrugs.has(ui) || inBranches(trees, ["D"]))
      .map(({ ui }) => ui),
  );
  const procedures = new Set(
    mesh.concepts.filter(({ trees }) => inBranches(trees, ["E02", "E04", "E07"])).map(({ ui }) => ui),
  );
  const analytes = new Set<string>(measurementConcepts);
  for (const { ui, trees } of mesh.concepts) {
    if (inBranches(trees, ["D01", "D06.472", MONOSACCHARIDE_BRANCH, "D23"])) analytes.add(ui);
  }
  const allowed = new Set(
    mesh.concepts
      .filter(
        ({ ui, trees }) =>
          // Legacy browser seeds do not carry tree numbers.
          !NON_ASSERTIONS.has(ui) &&
          (!trees.length ||
            SPECIFIC_FINDINGS.has(ui) ||
            analytes.has(ui) ||
            inBranches(trees, ["C"]) ||
            (!inBranches(trees, OBSERVATION_BRANCHES) &&
              (clinicalDrugs.has(ui) || inBranches(trees, ASSERTION_BRANCHES)))),
      )
      .map(({ ui }) => ui),
  );
  const abbrevs = abbreviationTerms(new Map(mesh.concepts.map(({ name, ui }) => [name, ui])));
  const expansions = new Map(
    abbrevs.flatMap(({ abbr, ui }) => {
      const concept = conceptsById.get(ui);
      const parts = concept && tokens(concept.name);
      return parts && parts.length > 1 ? [[abbr, parts] as const] : [];
    }),
  );
  const expansionCue = expansions.size ? new RegExp(`\\b(?:${[...expansions.keys()].join("|")})\\b`) : undefined;
  return { conceptsById, allowed, abbrevs, expansions, expansionCue, drugs, procedures, analytes };
}

const vocabularies = new WeakMap<PatientMesh, ReturnType<typeof assertionVocabulary>>();

function patientConceptInContext(text: string, start: number, surface: string, concept: string): boolean {
  if (concept === "D001172" && surface.toUpperCase() === "RA") {
    const prior = text.slice(0, start);
    return /\b(?:has|with|history of|diagnosed with|seropositive|seronegative)\s*$/i.test(prior);
  }
  return true;
}

function* locateMentions(
  text: string,
  mesh: PatientMesh,
  { conceptsById, allowed, abbrevs, expansions, expansionCue }: ReturnType<typeof assertionVocabulary>,
): Generator<LocatedMention> {
  const matches = mesh.dict.match(text, allowed);
  if (expansionCue?.test(text)) {
    const contextual = mesh.dict.match(text, allowed, expansions);
    // Only favor expansion where it grounds a longer original span than the literal match.
    for (const candidate of contextual) {
      const surface = text.slice(candidate.start, candidate.end);
      if (!expansionCue.test(surface) || tokens(surface).length < 2) continue;
      const overlapping = matches.filter(({ start, end }) => start < candidate.end && candidate.start < end);
      if (
        overlapping.every(
          ({ start, end }) =>
            candidate.start <= start && candidate.end >= end && candidate.end - candidate.start > end - start,
        )
      ) {
        for (const overlap of overlapping) matches.splice(matches.indexOf(overlap), 1);
        matches.push(candidate);
      }
    }
    matches.sort((a, b) => a.start - b.start);
  }
  for (const { ids, start, end, term } of matches) {
    const surface = text.slice(start, end);
    if (stopwords.has(stem(term))) continue;
    const candidates = ids.filter((id) => patientConceptInContext(text, start, surface, id));
    const compound = CLINICAL_COMPOUNDS[term.split(" ").map(stem).join(" ")];
    if (compound) {
      for (const concept of candidates) {
        if (compound.includes(conceptsById.get(concept)?.name ?? "")) yield { concept, start, end };
      }
      continue;
    }
    const exact = candidates.find((id) => normalize(conceptsById.get(id)?.name ?? "") === normalize(surface));
    const specific = candidates.filter((id) => {
      const trees = conceptsById.get(id)?.trees ?? [];
      return !candidates.some((other) =>
        conceptsById.get(other)?.trees.some((child) => trees.some((parent) => child.startsWith(parent + "."))),
      );
    });
    const concept = exact ?? (specific.length === 1 ? specific[0] : undefined);
    if (concept) yield { concept, start, end };
  }
  for (const { re, ui } of abbrevs) {
    if (!allowed.has(ui)) continue;
    for (const hit of text.matchAll(re)) {
      const start = hit.index;
      const end = start + hit[0].length;
      if (
        matches.some(
          (match) => match.start <= start && match.end >= end && (match.start !== start || match.end !== end),
        )
      ) {
        continue;
      }
      if (patientConceptInContext(text, start, hit[0], ui)) yield { concept: ui, start, end };
    }
  }
}

type NoteSection = "current" | "history" | "family" | "medications" | "plan" | "labs";

const sectionHeadings: readonly [RegExp, NoteSection][] = [
  [/^(?:(?:past )?(?:medical|surgical) history|pmh|psh|past procedures)\s*:/i, "history"],
  [/^(?:family history|fh)\s*:/i, "family"],
  [/^(?:(?:current |home |prior )?(?:medications|medicines)|meds)\s*:/i, "medications"],
  [/^(?:plan|assessment and plan|recommendations|follow-up plan)\s*:/i, "plan"],
  [/^(?:labs|laboratory|laboratory results|chemistry|blood tests|blood work)\s*:/i, "labs"],
  [/^(?:assessment|exam|history of present illness|hpi|symptoms|social history|current symptoms)\s*:/i, "current"],
];

function mentionClause(text: string, mention: { start: number; end: number }, separators: RegExp) {
  let start = 0;
  let end = text.length;
  for (const match of text.matchAll(separators)) {
    if (match.index + match[0].length <= mention.start) start = match.index + match[0].length;
    else if (match.index >= mention.end) {
      end = match.index;
      break;
    }
  }
  return { text: text.slice(start, end), start: mention.start - start, end: mention.end - start };
}

function isNonPatientMeasurement(
  frame: ReturnType<typeof assertionFrame>,
  section: NoteSection,
  measured: boolean,
  drug: boolean,
  analyte: boolean,
): boolean {
  if ((analyte || measured) && isMeasurementTarget(frame)) return true;
  if (measured || !(drug || analyte)) return false;
  if (isSusceptibility(frame)) return true;
  return section !== "medications" && !isAdministered(frame) && (analyte || section === "labs" || isLaboratory(frame));
}

function isDatedEvent(
  concept: string,
  trees: string[],
  when: Fact["when"],
  frame: ReturnType<typeof assertionFrame>,
): boolean {
  if ((when?.agoDays ?? 0) <= 0) return false;
  return (
    EPISODIC_CONCEPTS.has(concept) ||
    (!isOngoingTreatment(frame) &&
      (inBranches(trees, ["E04"]) || (inBranches(trees, ["E02"]) && isCompletedTreatment(frame))))
  );
}

function certaintyOf(
  scope: ReturnType<typeof mentionClause>,
  when: Fact["when"],
  concept: string,
  section: NoteSection,
  vocabulary: ReturnType<typeof assertionVocabulary>,
  measured: boolean,
): Certainty | undefined {
  const before = scope.text.slice(0, scope.start);
  const after = scope.text.slice(scope.end);
  const frame = assertionFrame(before, after);
  const drug = vocabulary.drugs.has(concept);
  const procedure = vocabulary.procedures.has(concept);
  const analyte = vocabulary.analytes.has(concept);
  if ((drug || procedure) && isPlanned(frame, section === "plan")) return undefined;
  if (isNonPatientMeasurement(frame, section, measured, drug, analyte)) return undefined;
  const mention = scope.text.slice(scope.start, scope.end);
  if (concernsRelative(before, mention, after, section === "family")) return "family";
  const prefix = tokens(before);
  const length = tokens(scope.text.slice(scope.start, scope.end)).length;
  if (
    isNegated(scope.text, prefix.length, prefix.length + length - 1) ||
    /^non[ -]smok/i.test(scope.text.slice(scope.start, scope.end))
  )
    return "absent";
  if (isUncertain(frame) || (when?.agoDays ?? 0) < 0) return "possible";
  if (
    /\b(?:prior|former|remote|resolved|previously had|used to have|status post|s\/p)\b/i.test(frame.cue) ||
    (section === "history" && (procedure || EPISODIC_CONCEPTS.has(concept))) ||
    /^\s+(?:has |had )?(?:resolved|remitted)\b/i.test(after) ||
    isDatedEvent(concept, vocabulary.conceptsById.get(concept)?.trees ?? [], when, frame) ||
    (EPISODIC_CONCEPTS.has(concept) && /\bhistory of\b/i.test(before))
  )
    return "past";
  return "present";
}

function measurementFacts(text: string): LocatedMention[] {
  const out: LocatedMention[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const tail = text.slice(cursor);
    const mention = findMeasurement(tail, true);
    if (!mention) break;
    const values = readMeasuredValues(tail, mention);
    const end = cursor + mention.end;
    if (mention.concept && values.length) {
      out.push({
        concept: mention.concept,
        start: end - mention.mention.length,
        end,
        values,
      });
    }
    cursor = end;
  }
  return out;
}

function readLocatedMentions(
  text: string,
  mesh: PatientMesh,
  vocabulary: ReturnType<typeof assertionVocabulary>,
): LocatedMention[] {
  const measured = measurementFacts(text);
  const local: LocatedMention[] = [];
  for (const mention of locateMentions(text, mesh, vocabulary)) {
    if (measured.some(({ start, end }) => start <= mention.start && end >= mention.end)) continue;
    const values = vocabulary.analytes.has(mention.concept)
      ? readMeasuredValues(text, {
          concept: mention.concept,
          mention: text.slice(mention.start, mention.end),
          end: mention.end,
        })
      : [];
    local.push(values.length ? { ...mention, values } : mention);
  }
  return local.concat(measured).sort((a, b) => a.start - b.start);
}

/** Read timestamped, source-grounded patient facts without retaining the input note on the graph. */
export function readPatientGraph(
  id: string,
  text: string,
  refDate: string,
  mesh: PatientMesh,
  options: { includeDrugClasses?: boolean } = {},
): PatientGraph {
  const ref = new Date(`${refDate}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(refDate) ||
    !Number.isFinite(ref.valueOf()) ||
    !ref.toISOString().startsWith(refDate)
  ) {
    throw new Error("An explicit ISO reference date is required");
  }
  const vocabulary = vocabularies.get(mesh) ?? assertionVocabulary(mesh);
  vocabularies.set(mesh, vocabulary);
  const drugClasses = new Map<string, string[]>();
  if (options.includeDrugClasses)
    for (const { from, to } of mesh.drugClasses) {
      const classes = drugClasses.get(from) ?? [];
      classes.push(to);
      drugClasses.set(from, classes);
    }
  const facts = new Map<string, Fact>();
  let section: NoteSection = "current";
  for (const sentence of sentences(text)) {
    section = sectionHeadings.find(([heading]) => heading.test(sentence.text))?.[1] ?? section;
    for (const mention of readLocatedMentions(sentence.text, mesh, vocabulary)) {
      const context = mentionClause(sentence.text, mention, /\b(?:but|however|whereas|while|although)\b/gi);
      const dated = mentionClause(context.text, context, /\b(?:and|or)\b/gi);
      const when = mentionTime(dated.text, dated, ref);
      const certainty = certaintyOf(context, when, mention.concept, section, vocabulary, mention.values !== undefined);
      if (!certainty) continue;
      const span = sentence.text.slice(mention.start, mention.end);
      for (const concept of [mention.concept, ...(drugClasses.get(mention.concept) ?? [])]) {
        for (const value of mention.values ?? [undefined]) {
          const fact: Fact = { concept, certainty, span, ...(when && { when }), ...(value && { value }) };
          facts.set(JSON.stringify(fact), fact);
        }
      }
    }
  }
  return patientGraphSchema.parse({
    id,
    refDate,
    age: readAge(text) ?? undefined,
    sex: readSex(text) ?? undefined,
    facts: [...facts.values()],
  });
}
