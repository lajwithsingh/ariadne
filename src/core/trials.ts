/**
 * ClinicalTrials.gov study records (the legacy XML format used by the TREC
 * 2021/2022 Clinical Trials snapshot of 27 April 2021) -> plain objects, plus
 * the eligibility text split into individual inclusion and exclusion
 * criteria.
 */
import { XMLParser } from "fast-xml-parser";

export interface Criterion {
  kind: "inc" | "exc";
  text: string;
}

export interface Trial {
  id: string;
  title: string;
  officialTitle: string;
  summary: string;
  description: string;
  conditions: string[];
  keywords: string[];
  conditionMesh: string[];
  interventionMesh: string[];
  interventions: string[];
  sex: "all" | "male" | "female";
  minAge: number | null;
  maxAge: number | null;
  healthyVolunteers: boolean;
  phase: string;
  status: string;
  eligibilityText: string;
  criteria: Criterion[];
}

const parser = new XMLParser({ ignoreAttributes: true, trimValues: true, parseTagValue: false });

const arr = <T>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const txt = (v: unknown): string => {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object" && v && "textblock" in v) return String((v as { textblock: unknown }).textblock ?? "");
  return String(v);
};

/** "18 Years" -> 18, "6 Months" -> 0.5, "N/A" -> null. */
export function parseAge(s: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(year|month|week|day|hour|minute)s?/i.exec(s ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const perYear: Record<string, number> = {
    year: 1,
    month: 12,
    week: 52.1775,
    day: 365.25,
    hour: 8766,
    minute: 525960,
  };
  return n / perYear[unit];
}

export function parseTrialXml(xml: string): Trial | null {
  const doc = parser.parse(xml)?.clinical_study;
  if (!doc) return null;
  const elig = doc.eligibility ?? {};
  const eligibilityText = normalizeEligibility(txt(elig.criteria));
  const sexRaw = String(elig.gender ?? "All").toLowerCase();
  return {
    id: String(doc.id_info?.nct_id ?? ""),
    title: txt(doc.brief_title),
    officialTitle: txt(doc.official_title),
    summary: txt(doc.brief_summary),
    description: txt(doc.detailed_description),
    conditions: arr(doc.condition).map(String),
    keywords: arr(doc.keyword).map(String),
    conditionMesh: arr(doc.condition_browse?.mesh_term).map(String),
    interventionMesh: arr(doc.intervention_browse?.mesh_term).map(String),
    interventions: arr(doc.intervention)
      .map((i: { intervention_name?: unknown }) => String(i?.intervention_name ?? ""))
      .filter(Boolean),
    sex: sexRaw === "male" ? "male" : sexRaw === "female" ? "female" : "all",
    minAge: parseAge(String(elig.minimum_age ?? "")),
    maxAge: parseAge(String(elig.maximum_age ?? "")),
    healthyVolunteers: /accepts/i.test(String(elig.healthy_volunteers ?? "")),
    phase: String(doc.phase ?? ""),
    status: String(doc.overall_status ?? ""),
    eligibilityText,
    criteria: splitCriteria(eligibilityText),
  };
}

function normalizeEligibility(text: string): string {
  return text.replace(/&#(?:x0*d|0*13);/gi, "\r").replace(/\r\n?/g, "\n");
}

/** Decode the same eligibility text block preserved by the compact registry export. */
export function parseEligibilityTextblock(text: string): string {
  return normalizeEligibility(txt(parser.parse("<criteria><textblock>" + text + "</textblock></criteria>")?.criteria));
}

const INC_HEAD = /^(?:key |main )?(?:(?:inclusion|eligibility) criteria\b|inclusion(?=\s*[:.–-]|\s*$))\s*:?/i;
const EXC_HEAD = /^(?:key |main )?(?:(?:exclusion|non[- ]inclusion) criteria\b|exclusion(?=\s*[:.–-]|\s*$))\s*:?/i;

/**
 * Split an eligibility text block into criteria. Section headers decide the
 * kind; bullets (-, *, numbers) or blank lines separate the items. Text
 * with no headers is treated as inclusion.
 */
export function splitCriteria(block: string): Criterion[] {
  if (!block.trim()) return [];
  const lines = block.replace(/\r/g, "").split("\n");
  const out: Criterion[] = [];
  let kind: "inc" | "exc" = "inc";
  let current: string[] = [];
  const flush = () => {
    const text = current.join(" ").replace(/\s+/g, " ").trim();
    current = [];
    if (text.length >= 3) out.push({ kind, text });
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    // A header line switches the section; text after the colon starts a criterion.
    const header = EXC_HEAD.test(line) ? "exc" : INC_HEAD.test(line) ? "inc" : null;
    if (header) {
      flush();
      kind = header;
      const rest = line.replace(header === "exc" ? EXC_HEAD : INC_HEAD, "").replace(/^[\s:.-]+/, "");
      if (rest.length > 3) current.push(rest);
      continue;
    }
    if (/^(?:[-*•·]|\d{1,2}[.)]|[a-z][.)])\s+/.test(line)) {
      flush();
      current.push(line.replace(/^(?:[-*•·]|\d{1,2}[.)]|[a-z][.)])\s+/, ""));
    } else current.push(line);
  }
  flush();
  return out;
}

/** The text BM25 indexes for a trial. */
export function trialSearchText(t: Trial): string {
  return [t.title, t.officialTitle, t.conditions.join(". "), t.keywords.join(". "), t.summary, t.eligibilityText].join(
    "\n",
  );
}
