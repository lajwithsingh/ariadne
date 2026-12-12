/**
 * Text helpers shared by the patient and trial readers: normalisation,
 * tokens, sentences, a phrase dictionary (longest match first) and a small
 * NegEx-style negation check.
 */

export function normalize(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9'+\-/.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Word tokens with their character offsets in the original string. */
export interface Token {
  text: string;
  start: number;
  end: number;
}

const TOKEN = /[A-Za-z0-9]+(?:[-'’][A-Za-z0-9]+)*/g;

export function tokens(s: string): Token[] {
  const out: Token[] = [];
  for (const m of s.matchAll(TOKEN)) {
    out.push({ text: normalize(m[0]).replace(/-/g, " "), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  // Hyphenated words become several tokens so "non-small-cell" matches "non small cell".
  return out.flatMap((t) => {
    const parts = t.text.split(" ").filter(Boolean);
    return parts.length === 1
      ? [{ ...t, text: parts[0] }]
      : parts.map((p) => ({ text: p, start: t.start, end: t.end }));
  });
}

/** Split text into sentences, keeping offsets. Good enough for clinical notes. */
export function sentences(s: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  const re = /(?:[^.;!?\n]|(?<=\d)\.(?=\d))+(?:[.;!?]+|\n|$)/g;
  for (const m of s.matchAll(re)) {
    const text = m[0].trim();
    if (text) out.push({ text, start: (m.index ?? 0) + m[0].indexOf(text) });
  }
  return out;
}

// ---------------------------------------------------------------- dictionary

/** Light plural folding so "diseases" matches "disease" and "therapies" matches "therapy". */
export function stem(w: string): string {
  if (w.endsWith("'s")) w = w.slice(0, -2);
  if (w.length <= 3) return w;
  if (w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.endsWith("sses")) return w.slice(0, -2);
  if (w.endsWith("s") && !/(ss|us|is|os)$/.test(w)) return w.slice(0, -1);
  return w;
}

interface TrieNode {
  next: Map<string, TrieNode>;
  ids: Set<string>;
  abbreviations?: Set<string>;
}

/** A token trie for longest-match phrase lookup. */
export class PhraseDict {
  private root: TrieNode = { next: new Map(), ids: new Set() };
  size = 0;

  add(term: string, id: string): void {
    const toks = tokens(term).map((t) => stem(t.text));
    if (toks.length === 0) return;
    let node = this.root;
    for (const t of toks) {
      let n = node.next.get(t);
      if (!n) {
        n = { next: new Map(), ids: new Set() };
        node.next.set(t, n);
      }
      node = n;
    }
    const targets = /^[A-Z]{3}$/.test(term) ? (node.abbreviations ??= new Set()) : node.ids;
    if (!targets.has(id)) {
      targets.add(id);
      this.size++;
    }
  }

  /**
   * Find non-overlapping longest matches in `text`. Returns each match with
   * its allowed concept ids, its span and its token index (for negation scope).
   * Optional case-sensitive expansions leave the character offsets in the original text.
   */
  match(
    text: string,
    allowed?: ReadonlySet<string>,
    expansions?: ReadonlyMap<string, readonly Token[]>,
  ): { ids: string[]; term: string; start: number; end: number; tokenIndex: number; tokenEnd: number }[] {
    const toks = tokens(text).flatMap((t) => {
      const parts = expansions?.get(text.slice(t.start, t.end));
      return parts
        ? parts.map((part, i) => ({
            ...t,
            text: part.text,
            key: stem(part.text),
            startWord: i === 0,
            endWord: i === parts.length - 1,
          }))
        : [{ ...t, key: stem(t.text), startWord: true, endWord: true }];
    });
    const out: { ids: string[]; term: string; start: number; end: number; tokenIndex: number; tokenEnd: number }[] = [];
    let i = 0;
    while (i < toks.length) {
      if (!toks[i].startWord) {
        i++;
        continue;
      }
      let node: TrieNode | undefined = this.root;
      let best: { j: number; ids: string[] } | null = null;
      for (let j = i; j < toks.length && node; j++) {
        node = node.next.get(toks[j].key);
        if (node && toks[j].endWord && (node.ids.size || node.abbreviations?.size)) {
          const exact = i === j && /^[A-Z]{3}$/.test(text.slice(toks[i].start, toks[j].end));
          const ids = exact && node.abbreviations ? [...new Set([...node.ids, ...node.abbreviations])] : [...node.ids];
          if (allowed) {
            const filtered = ids.filter((id) => allowed.has(id));
            if (filtered.length) best = { j, ids: filtered };
            continue;
          }
          if (ids.length) best = { j, ids };
        }
      }
      if (best) {
        out.push({
          ids: best.ids,
          term: toks
            .slice(i, best.j + 1)
            .map((t) => t.text)
            .join(" "),
          start: toks[i].start,
          end: toks[best.j].end,
          tokenIndex: i,
          tokenEnd: best.j,
        });
        i = best.j + 1;
      } else i++;
    }
    return out;
  }
}

// ------------------------------------------------------------------ negation

/** Triggers that negate what follows them within the same clause. */
const PRE_NEGATION = [
  "no",
  "not",
  "without",
  "denies",
  "denied",
  "denying",
  "negative for",
  "free of",
  "absence of",
  "no history of",
  "no prior",
  "no previous",
  "no evidence of",
  "never",
  "rules out",
  "ruled out",
  "no known",
  "no signs of",
  "no symptoms of",
  "neither",
  "nor",
  "unremarkable for",
  "unable to perform",
  "didn't",
  "doesn't",
  "don't",
  "hasn't",
  "haven't",
  "hadn't",
  "isn't",
  "wasn't",
  "aren't",
  "weren't",
  "can't",
  "cannot",
];
/** Triggers that negate what precedes them. */
const POST_NEGATION = [
  "was ruled out",
  "is ruled out",
  "are ruled out",
  "unlikely",
  "was negative",
  "were negative",
  "is negative",
  "absent",
];
/** Words that end a negation's scope. */
const SCOPE_BREAK = new Set([
  "but",
  "however",
  "although",
  "except",
  "aside",
  "which",
  "who",
  "presents",
  "presented",
  "reports",
  "reported",
  "endorses",
  "has",
  "developed",
  "takes",
  "taking",
  "received",
  "underwent",
  "whereas",
  "while",
]);

const preTriggers = PRE_NEGATION.map((t) => tokens(t).map((x) => x.text));
const postTriggers = POST_NEGATION.map((t) => tokens(t).map((x) => x.text));

/**
 * Is the token span [from, to] negated within its clause? Pre-triggers can
 * carry across lists; post-triggers must follow within three tokens.
 */
export function isNegated(sentence: string, from: number, to: number): boolean {
  const offsets = tokens(sentence);
  const toks = offsets.map((t) => t.text);
  const start = offsets[from]?.start;
  if (start === undefined) return false;
  for (let i = 0; i < from; i++) {
    for (const trig of preTriggers) {
      if (trig.every((w, k) => toks[i + k] === w)) {
        const after = i + trig.length;
        if (after > from) continue;
        const between = toks.slice(after, from);
        if (!between.some((w) => SCOPE_BREAK.has(w)) && !/[;.!?\n]/.test(sentence.slice(offsets[after - 1].end, start)))
          return true;
      }
    }
  }
  for (let i = to + 1; i <= Math.min(toks.length - 1, to + 3); i++) {
    for (const trig of postTriggers) {
      if (
        trig.every((w, k) => toks[i + k] === w) &&
        !/[,;.!?\n]/.test(sentence.slice(offsets[to].end, offsets[i].start))
      )
        return true;
    }
  }
  return false;
}

/** Words that weaken an exclusion: the criterion targets a narrower state than the bare concept. */
export const QUALIFIERS = new Set([
  "uncontrolled",
  "unstable",
  "severe",
  "active",
  "acute",
  "recent",
  "within",
  "current",
  "currently",
  "symptomatic",
  "significant",
  "clinically",
  "decompensated",
  "untreated",
  "poorly",
  "progressive",
  "advanced",
  "refractory",
  "major",
  "serious",
  "end",
  "stage",
  "grade",
  "class",
  "requiring",
  "bilateral",
  "unilateral",
  "ipsilateral",
  "contralateral",
  "invasive",
  "noninvasive",
]);

const clinicalDetail =
  /\b(?:class|stage|grade)\s+(?:[ivx]+|\d+)(?:(?:\s+or\s+|\s*[/–-]\s*)(?:[ivx]+|\d+))*\b|\b(?:HER[- ]*2|ER|PR|HR|PD[- ]?L1|ALK|EGFR|KRAS|BRCA[12]?)\s*[- ]\s*(?:positive|negative)\b|\bnon[- ]invasive\b|\b(?:same|opposite|left|right)\s+breast\b/gi;
const metastaticSite =
  /\b(?:central nervous system|CNS|brain|dura mater|leptomeningeal|bone|liver|lung|distant|regional)\b(?=\s+metasta)/gi;
const tnm = /\b(?:T[0-4][a-c]?|N[0-3][a-c]?|M[01][a-c]?)(?:\s+or\s+(?:T[0-4][a-c]?|N[0-3][a-c]?|M[01][a-c]?))*\b/g;

function canonicalQualifier(text: string): string {
  return text
    .replace(/\bHER[- ]*2\b/gi, "HER2")
    .replace(/\bCNS\b/gi, "central nervous system")
    .replace(/\b(?:class|stage|grade)\s+[ivx0-9]+(?:\s*\/\s*[ivx0-9]+)+/gi, (series) =>
      series.replace(/\s*\/\s*/g, " or "),
    );
}

/** Locate clinical stage, class, site and biomarker restrictions that must stay attached to a diagnosis. */
export function specializedQualifierSpans(text: string): { start: number; end: number; text: string }[] {
  return [...text.matchAll(clinicalDetail), ...text.matchAll(tnm), ...text.matchAll(metastaticSite)].map((match) => ({
    text: tokens(canonicalQualifier(match[0]))
      .map(({ text }) => text)
      .join(" "),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** Read restrictions that require more evidence than the underlying concept. */
export function ruleQualifiers(text: string, detail = specializedQualifierSpans(text)): string[] {
  return [
    ...new Set([
      ...tokens(text)
        .filter(({ text, start, end }) => QUALIFIERS.has(text) && !detail.some((q) => q.start <= start && end <= q.end))
        .map(({ text }) => text),
      ...detail.map((q) => q.text),
    ]),
  ];
}

/** Require the linked fact to affirm one grounded alternative for a qualifier. */
export function supportsQualifier(fact: string, qualifier: string): boolean {
  const normalizedFact = canonicalQualifier(fact);
  const words = tokens(normalizedFact);
  const [first, ...others] = qualifier.split(/\s+or\s+/i);
  const prefix = /^(class|stage|grade)\b/.exec(first)?.[1];
  const alternatives = [first, ...others.map((part) => (prefix ? prefix + " " + part : part))];
  return alternatives.some((part) => {
    const expected = tokens(part).map(({ text }) => text);
    return (
      expected.length > 0 &&
      words.some(
        (_, start) =>
          expected.every((word, index) => words[start + index]?.text === word) &&
          !(part === "invasive" && words[start - 1]?.text === "non") &&
          !isNegated(normalizedFact, start, start + expected.length - 1),
      )
    );
  });
}
