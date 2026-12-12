/**
 * MeSH (Medical Subject Headings, US National Library of Medicine) reader.
 *
 * MeSH is the concept graph Ariadne reasons over: every descriptor is a
 * Concept, and every tree number gives a BROADER edge to its parent. Entry
 * terms become the phrase dictionary that reads patient notes and trial
 * criteria. Source: the ASCII descriptor file d2025.bin from
 * https://nlmpubs.nlm.nih.gov/projects/mesh/2025/asciimesh/ (NLM's last ASCII edition).
 */
import { PhraseDict, stem, tokens } from "./text.js";

/** A MeSH descriptor or a supplementary pharmaceutical concept. */
export interface Descriptor {
  ui: string;
  name: string;
  entries: string[];
  trees: string[];
  actions?: string[];
  mappedHeadings?: string[];
}

/** Parse ASCII descriptors and supplementary drug records, optionally selecting supplementary IDs. */
export function parseAsciiMesh(text: string, supplementaryIds?: ReadonlySet<string>): Descriptor[] {
  const out: Descriptor[] = [];
  for (const rec of text.split(/^\*NEWRECORD[ \t]*\r?$/m)) {
    if (/^RECTYPE = C\r?$/m.test(rec)) {
      const id = /^UI = (C\d+)\r?$/m.exec(rec)?.[1];
      if (!id || (supplementaryIds && !supplementaryIds.has(id))) continue;
      if (!/^(?:PA = |ST = T121\r?$|HM = \*?D000971-)/m.test(rec)) continue;
    }
    let ui = "";
    let name = "";
    const entries: string[] = [];
    const trees: string[] = [];
    const actions: string[] = [];
    const mappedHeadings: string[] = [];
    for (const line of rec.split(/\r?\n/)) {
      const eq = line.indexOf(" = ");
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 3).trim();
      if (key === "MH" || key === "NM") name = value;
      else if (key === "UI") ui = value;
      else if (key === "MN") trees.push(value);
      else if (key === "PA") actions.push(value);
      else if (key === "HM") mappedHeadings.push(value);
      else if (key === "ENTRY" || key === "PRINT ENTRY" || key === "SY") entries.push(value.split("|")[0]);
    }
    if (ui && name) out.push({ ui, name, entries, trees, actions, mappedHeadings });
  }
  return out;
}

/** MeSH branch for simple sugars, including their named blood measurements. */
export const MONOSACCHARIDE_BRANCH = "D09.947.875";

/** MeSH branches used for anatomy, diseases, procedures, drug actions and measurements. */
export const DEFAULT_BRANCHES = [
  "A",
  "C",
  "F03",
  "F01.145",
  "F01.470",
  "F01.658.293",
  "E01",
  "E02",
  "E04",
  "E07.695.750",
  "E07.132.500",
  "E07.190.250.510",
  "E07.305.250.750",
  "D01.268.380.400.500.496",
  "D04.210.500.812.768",
  "D06.472.931.812",
  MONOSACCHARIDE_BRANCH,
  "D27.505",
  "G08.686.157.500",
  "G08.686.784.769",
];

export function inBranches(trees: string[], branches: string[]): boolean {
  return trees.some((t) =>
    branches.some((b) => t === b || t.startsWith(b + ".") || (b.length === 1 && t.startsWith(b))),
  );
}

/**
 * Everyday clinical wording missing from MeSH entry terms, including variants from 2021 reader development.
 */
const CLINICAL_SYNONYMS: Record<string, string[]> = {
  "Diabetes Mellitus": ["diabetes", "diabetic"],
  "Diabetes Mellitus, Type 1": ["type 1 diabetes", "type I diabetes", "type 1 DM", "insulin dependent diabetic"],
  "Diabetes Mellitus, Type 2": ["type 2 diabetes", "type II diabetes", "type 2 DM"],
  "Heart Diseases": ["cardiac disease", "heart condition"],
  "Cardiovascular Diseases": ["cardiac or vascular disease"],
  "Kidney Diseases": ["renal disease"],
  "Liver Diseases": ["hepatic disease"],
  "Lung Diseases": ["pulmonary disease"],
  Hypertension: ["high blood pressure", "hypertensive"],
  Pregnancy: ["pregnant"],
  Neoplasms: ["cancer", "malignancy", "malignancies", "tumor", "tumour", "malignant disease"],
  "Neoplasm Metastasis": ["metastases", "metastatic disease", "metastatic"],
  Fever: ["febrile"],
  "Abdominal Pain": [
    "pain in the abdomen",
    "pain in her abdomen",
    "pain in his abdomen",
    "pain in the lower abdomen",
    "right lower quadrant pain",
    "left lower quadrant pain",
    "right upper quadrant pain",
    "left upper quadrant pain",
    "RLQ pain",
    "LLQ pain",
    "RUQ pain",
    "LUQ pain",
  ],
  "Flank Pain": ["pain in the flank", "pain in her flank", "pain in his flank", "flank discomfort"],
  Anorexia: ["loss of appetite", "poor appetite", "decreased appetite"],
  Edema: ["leg swelling", "ankle swelling", "pedal swelling", "swelling of the legs"],
  Depression: ["depressed mood"],
  Aggression: ["aggressive behavior", "aggressive behaviour"],
  Atrophy: ["atrophic"],
  Menopause: ["menopausal"],
  Postmenopause: ["postmenopausal", "post menopausal"],
  "Hashimoto Disease": ["Hashimoto", "Hashimoto thyroiditis"],
  Stents: ["stented", "stenting"],
  "Alcohol Drinking": ["alcohol use", "drinks alcohol", "drinking alcohol", "alcohol intake"],
  Smoking: ["smoker", "current smoker", "non-smoker", "tobacco smoking", "smokes"],
  "Pacemaker, Artificial": ["pacemaker"],
  "Intrauterine Devices": ["IUD", "IUDs"],
  "Catheters, Indwelling": ["indwelling catheter", "Foley catheter", "Foley"],
  "Iodine Radioisotopes": ["radioiodine", "radioactive iodine", "I-131", "radioactive iodine ablation", "RAI ablation"],
  "Vitamin D": ["vit D"],
  Thyroxine: ["levothyroxine"],
  "Menstruation Disturbances": ["irregular menses", "irregular periods", "menstrual irregularity"],
  Adenoma: ["macroadenoma", "microadenoma"],
  "Cesarean Section": ["c-section", "caesarean section"],
  "Lymphatic Metastasis": ["nodal metastases", "lymph node metastases", "metastatic lymph nodes"],
  "Lymphoma, B-Cell, Marginal Zone": ["marginal zone lymphoma"],
  "Ureteral Calculi": ["ureteral stone", "ureteric stone"],
  "Intestinal Obstruction": ["bowel obstruction"],
  "Intestinal Perforation": ["perforated bowel", "bowel perforation", "perforated intestine"],
  Sepsis: ["urosepsis"],
  Hyperlipidemias: ["hyperlipidaemia", "dyslipidemia"],
  Epilepsy: ["seizure disorder"],
  "Drug Therapy": ["chemotherapy"],
  Radiotherapy: ["radiation therapy", "radiation treatment", "XRT"],
  "Cardiopulmonary Resuscitation": ["CPR"],
  "Substance-Related Disorders": ["substance abuse", "drug abuse"],
  Alcoholism: ["alcohol abuse", "alcohol dependence"],
  Obesity: ["obese"],
};

const rChop = ["Rituximab", "CHOP protocol"];

/** Surface forms that explicitly assert more than one concept at the same span. */
export const CLINICAL_COMPOUNDS: Record<string, readonly string[]> = {
  "pancreatic adenocarcinoma": ["Pancreatic Neoplasms", "Adenocarcinoma"],
  hepatosplenomegaly: ["Hepatomegaly", "Splenomegaly"],
  "r chop": rChop,
  "r chop chemotherapy": rChop,
  "r chop protocol": rChop,
};

type Edge = { from: string; to: string };

/** The MeSH nodes, classification edges and shared phrase dictionary. */
export interface MeshGraph {
  concepts: { ui: string; name: string; trees: string[] }[];
  /** child ui -> parent ui, one per tree position, deduplicated. */
  broader: Edge[];
  drugClasses: (Edge & { source: "PA" | "tree" })[];
  terms: [term: string, id: string][];
  dict: PhraseDict;
}

/** Individual dictionary aliases excluded by the 2021 eligibility-criteria audit. */
export const DICTIONARY_NOISE: readonly string[] = [
  "affect",
  "appendix",
  "arm",
  "birth",
  "cell",
  "contraindication",
  "diagnosis",
  "disease",
  "emergency",
  "screening",
  "syndrome",
  "therapeutic",
  "therapy",
  "tissue",
  "treatment",
];

// Explicit chemical families used in eligibility rules. Pharmacologic actions come from PA fields.
const structuralClasses = new Set(["D018943"]); // Anthracyclines

/** Keep multiword phrases, lexical words and published three-letter acronyms. */
function usableTerm(term: string): boolean {
  const toks = tokens(term);
  if (toks.length === 0) return false;
  if (/^[a-z][ -]\d{1,3}$/i.test(term)) return false;
  if (toks.length === 1 && toks[0].text.length < 4 && !/^[A-Z]{3}$/.test(term)) return false;
  // Inverted headings like "Diabetes Mellitus, Type 2" are kept; the dictionary also gets the natural order below.
  return true;
}

/** "Diabetes Mellitus, Type 2" -> "Type 2 Diabetes Mellitus". */
function naturalOrder(term: string): string | null {
  const parts = term.split(", ");
  if (parts.length !== 2) return null;
  return `${parts[1]} ${parts[0]}`;
}

function assertAcyclic(concepts: readonly Descriptor[], edges: readonly Edge[]): void {
  const parents = new Map<string, string[]>();
  const incoming = new Map(concepts.map(({ ui }) => [ui, 0]));
  for (const { from, to } of edges) {
    const next = parents.get(from) ?? [];
    next.push(to);
    parents.set(from, next);
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
  }
  const pending = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
  for (let i = 0; i < pending.length; i++) {
    for (const parent of parents.get(pending[i]) ?? []) {
      const count = (incoming.get(parent) ?? 0) - 1;
      incoming.set(parent, count);
      if (count === 0) pending.push(parent);
    }
  }
  if (pending.length !== concepts.length) throw new Error("Cycle in the MeSH BROADER hierarchy");
}

function broaderEdges(keep: readonly Descriptor[], byTree: ReadonlyMap<string, string>): Edge[] {
  const keepUi = new Set(keep.map((d) => d.ui));
  const seen = new Set<string>();
  const broader: Edge[] = [];
  for (const d of keep) {
    for (const t of d.trees) {
      const dot = t.lastIndexOf(".");
      if (dot < 0) continue;
      const parent = byTree.get(t.slice(0, dot));
      if (!parent || parent === d.ui || !keepUi.has(parent)) continue;
      const k = `${d.ui}>${parent}`;
      if (seen.has(k)) continue;
      seen.add(k);
      broader.push({ from: d.ui, to: parent });
    }
  }
  return broader;
}

function classEdges(descriptors: readonly Descriptor[]): MeshGraph["drugClasses"] {
  const byId = new Map(descriptors.map((d) => [d.ui, d]));
  const byName = new Map(descriptors.filter((d) => d.ui.startsWith("D")).map((d) => [d.name, d]));
  const familyTrees = descriptors
    .filter((d) => structuralClasses.has(d.ui))
    .flatMap((d) => d.trees.map((tree) => ({ id: d.ui, tree })));
  const ref = (field: string) => {
    const id = /^\*?(D\d+)(?:[-/]|$)/.exec(field)?.[1];
    return id ? byId.get(id) : byName.get(field);
  };
  const edges: MeshGraph["drugClasses"] = [];
  for (const drug of descriptors) {
    const targets = new Map<string, "PA" | "tree">();
    for (const action of drug.actions ?? []) {
      const target = ref(action);
      if (target) targets.set(target.ui, "PA");
    }
    for (const { id, tree } of familyTrees) {
      if (!targets.has(id) && drug.trees.some((t) => t.startsWith(tree + "."))) {
        targets.set(id, "tree");
      }
    }
    for (const [to, source] of targets) if (to !== drug.ui) edges.push({ from: drug.ui, to, source });
  }
  return edges;
}

/** Project the requested MeSH branches, published class mappings and audited aliases. */
export function buildMeshGraph(
  descriptors: readonly Descriptor[],
  branches = DEFAULT_BRANCHES,
  excludedTerms = DICTIONARY_NOISE,
): MeshGraph {
  const includesDrugs = inBranches(["D27.505"], branches);
  const drugClasses = includesDrugs ? classEdges(descriptors) : [];
  const classNodes = new Set(drugClasses.flatMap(({ from, to }) => [from, to]));
  const keep = descriptors.filter(
    (d) => (includesDrugs && d.ui.startsWith("C")) || classNodes.has(d.ui) || inBranches(d.trees, branches),
  );
  const byTree = new Map(descriptors.flatMap((d) => d.trees.map((tree) => [tree, d.ui])));
  const broader = broaderEdges(keep, byTree);
  assertAcyclic(keep, broader);
  const dict = new PhraseDict();
  const terms: MeshGraph["terms"] = [];
  const key = (term: string) =>
    tokens(term)
      .map((token) => stem(token.text))
      .join(" ");
  const blocked = new Set(excludedTerms.map(key));
  const add = (term: string, ui: string) => {
    if (blocked.has(key(term))) return;
    const before = dict.size;
    dict.add(term, ui);
    if (before !== dict.size) terms.push([term, ui]);
  };
  for (const d of keep) {
    for (const term of [d.name, ...d.entries]) {
      if (!usableTerm(term)) continue;
      add(term, d.ui);
      const nat = naturalOrder(term);
      if (nat) add(nat, d.ui);
    }
  }
  const byName = new Map(keep.map((d) => [d.name, d.ui]));
  for (const [heading, terms] of Object.entries(CLINICAL_SYNONYMS)) {
    const ui = byName.get(heading);
    if (ui) for (const t of terms) add(t, ui);
  }
  for (const [term, headings] of Object.entries(CLINICAL_COMPOUNDS)) {
    for (const heading of headings) {
      const ui = byName.get(heading);
      if (ui) add(term, ui);
    }
  }
  return { concepts: keep.map((d) => ({ ui: d.ui, name: d.name, trees: d.trees })), broader, drugClasses, dict, terms };
}
