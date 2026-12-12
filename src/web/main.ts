/** Four local clinical trial workflows, backed by Relate WASM in a dedicated worker. */
import benchmark from "../../results/2021.json" with { type: "json" };
import reader from "../../results/reader-dev2-2021.json" with { type: "json" };
import readerGate from "../../results/reader-2021.json" with { type: "json" };
import chia from "../../results/chia.json" with { type: "json" };
import lockedout from "../../results/lockedout-2021.json" with { type: "json" };
import type { ClaimCheck, Proof, Route, Verdict } from "../core/contracts.js";
import { SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { candidateCypher } from "../store/cypher.js";
import { sentences } from "../core/text.js";
import { dateFromEpochDay, utcEpochDay } from "../core/temporal.js";
import type { createDemoEngine, DemoSeed } from "./engine.js";
import { aiContext, aiProviders, askAi } from "./ai.js";
import { answerQuestion, blockers, changes, missing, openFacts, suggestedQuestions, type RuleView } from "./insight.js";
import type { DemoRequest } from "./worker.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const disclaimer = "Ariadne explains trial rules. It is not medical advice.";

/** Trials shown on one page of a verdict list. */
const PAGE_SIZE = 20;

/** Condition groups for the trial filter, matched against a trial's conditions and title. */
const conditionGroups = [
  ["breast", "Breast cancer", /breast/i],
  ["lung-cancer", "Lung cancer", /lung (cancer|neoplasm|carcinoma)|nsclc|sclc|small cell/i],
  ["colorectal", "Colorectal cancer", /colo|rectal|bowel cancer/i],
  ["prostate", "Prostate cancer", /prostat/i],
  ["diabetes", "Diabetes", /diabet/i],
  ["heart", "Heart disease", /heart|cardi|coronary|myocard|atrial|angina/i],
  ["stroke", "Stroke", /stroke|cerebrovascular/i],
  ["kidney", "Kidney disease", /kidney|renal/i],
  ["airways", "COPD and asthma", /copd|asthma|pulmonary disease|bronch/i],
] as const;
const badges = { eligible: "✓ Eligible", ruled_out: "✕ Ruled out", needs_checking: "? Needs checking" };

type Engine = ReturnType<typeof createDemoEngine>;
type Answer =
  | { type: "ready"; seed: DemoSeed }
  | { type: "result"; result: ReturnType<Engine["match"]> }
  | { type: "rehearsal"; result: ReturnType<Engine["match"]> }
  | { type: "routes"; trial: string; routes: Route[] }
  | { type: "claims"; checks: ClaimCheck[] }
  | { type: "team"; trial: string; result: ReturnType<Engine["team"]> }
  | { type: "error"; message: string };

function proofSpan(text: string, span: string): string {
  const start = text.indexOf(span);
  if (start === -1) return esc(text);
  return (
    esc(text.slice(0, start)) +
    '<span class="rule-span">' +
    esc(span) +
    "</span>" +
    esc(text.slice(start + span.length))
  );
}

function badge(state: Verdict["state"]): string {
  return '<span class="pill ' + state + '">' + badges[state] + "</span>";
}

const clip = (text: string, length: number) => (text.length > length ? text.slice(0, length - 1) + "…" : text);

/** The ages a trial accepts, as shown in the results table. */
function ageRange({ minAge, maxAge }: { minAge: number | null; maxAge: number | null }): string | undefined {
  if (minAge === null && maxAge === null) return undefined;
  if (maxAge === null) return minAge + "+";
  return (minAge ?? 0) + "–" + maxAge;
}

function plainProof(proof: Proof) {
  if (proof.value === "unknown") return "Your note does not give enough information to check this rule.";
  if (proof.value === "true" && !proof.atom.value && proof.path && proof.path.length > 1)
    return (
      "Your note mentions “" +
      (proof.fact?.span ?? proof.path[0]) +
      "”. The trial rule covers " +
      proof.path.at(-1) +
      "."
    );
  return proof.reason.replace("The record", "Your note").replace("documents", "mentions").replace(/ → /g, " within ");
}

/** Show the Cypher behind a proof, so the reader sees what Relate ran and that nothing was kept. */
function relateQuery(paths: number): string {
  const cypher = candidateCypher
    .replace(/^\n/, "")
    .split("\n")
    .map((line) => line.replace(/^ {2}/, ""))
    .filter((line) => line.trim())
    .join("\n")
    .trim();
  return (
    '<details class="relate-query"><summary>How Relate found this</summary>' +
    "<p>Your note\u2019s facts were loaded as a patient graph in a Relate transaction. This Cypher walked the MeSH hierarchy from each fact to the concepts in the trial\u2019s rules, and the transaction was then rolled back, so nothing was stored.</p>" +
    "<pre><code>" +
    esc(cypher) +
    '</code></pre><p class="caption">' +
    paths +
    (paths === 1 ? " path" : " paths") +
    " returned for this trial.</p></details>"
  );
}

function proofGraph(note: string, fact: string, path: readonly string[], rule: string, open = false): string {
  const matches = sentences(note).filter(({ text }) => text.includes(fact));
  const quote = matches.length === 1 ? matches[0].text : fact;
  const nodes = [["Note", quote], ...path.map((name) => ["MeSH", name]), ["Rule", rule]];
  const labels = nodes
    .map(([kind, text], i) => {
      const y = 27 + i * 51;
      const short = text.length > 42 ? text.slice(0, 39) + "…" : text;
      return `<g><title>${esc(text)}</title><circle cx="14" cy="${y}" r="4"/><text x="29" y="${y - 4}" class="graph-kind">${kind}</text><text x="29" y="${y + 13}">${esc(short)}</text></g>`;
    })
    .join("");
  return (
    '<details class="proof-graph' +
    (open ? " open" : "") +
    '"><summary>Graph path</summary>' +
    '<svg aria-hidden="true" viewBox="0 0 350 ' +
    nodes.length * 51 +
    '">' +
    '<path class="proof-thread" pathLength="1" d="M14 27V' +
    (27 + (nodes.length - 1) * 51) +
    '"/>' +
    labels +
    "</svg><p><q>" +
    esc(quote) +
    '</q></p><p class="mono">' +
    path.map(esc).join(" → ") +
    "</p></details>"
  );
}

/** One rule of a trial and the evidence that reached it. */
interface GraphLane {
  value: string;
  kind?: "inc" | "exc";
  rule: string;
  fact?: string;
  path?: readonly string[];
}

/**
 * The decision as a graph: each lane runs from the note\u2019s fact through its MeSH path to the trial rule,
 * and every lane ends at the verdict. Colour never stands alone; each rule carries a mark and a word.
 */
function decisionGraph(state: Verdict["state"], everything: readonly GraphLane[]): string {
  const all = everything.filter(({ fact }) => fact);
  if (!all.length)
    return (
      '<figure class="decision-graph quiet"><h3>How Ariadne decided</h3><p>Nothing in the note matches any of this trial\u2019s ' +
      everything.length +
      " rules, so nothing rules the trial out and nothing confirms it. The rules are listed below for someone to check.</p></figure>"
    );
  const width = 156;
  const height = 44;
  const gapX = 36;
  const gapY = 18;
  const pad = 8;
  const mark = ({ value, kind }: GraphLane) =>
    value === "unknown" ? "?" : (kind === "exc") === (value === "false") ? "✓" : "✕";
  const order = { "✕": 0, "?": 1, "✓": 2 };
  const lanes = [...all].sort((a, b) => order[mark(a)] - order[mark(b)]).slice(0, 8);
  const clip = (text: string) => (text.length > 21 ? text.slice(0, 20) + "…" : text);
  const levels = (path: readonly string[] = []) =>
    path.length > 4 ? [path[0], "+" + (path.length - 3) + " levels", ...path.slice(-2)] : [...path];
  const middle = Math.max(0, ...lanes.map(({ path }) => levels(path).length));
  const columns = middle + 3;
  const x = (column: number) => pad + column * (width + gapX);
  const y = (row: number) => pad + row * (height + gapY);
  const total = pad * 2 + lanes.length * height + (lanes.length - 1) * gapY;
  const verdictY = (total - height) / 2;
  const tone = (lane: GraphLane) => ({ "✕": "bad", "?": "open", "✓": "ok" })[mark(lane)];
  const node = (column: number, top: number, label: string, text: string, className: string) =>
    '<g class="node ' +
    className +
    '"><title>' +
    esc(text) +
    '</title><rect x="' +
    x(column) +
    '" y="' +
    top +
    '" width="' +
    width +
    '" height="' +
    height +
    '" rx="6"/><text class="k" x="' +
    (x(column) + 10) +
    '" y="' +
    (top + 15) +
    '">' +
    esc(label) +
    '</text><text x="' +
    (x(column) + 10) +
    '" y="' +
    (top + 33) +
    '">' +
    esc(clip(text)) +
    "</text></g>";
  const edge = (from: number, fromTop: number, to: number, toTop: number, className: string) => {
    const x1 = x(from) + width;
    const x2 = x(to);
    const mid = (x1 + x2) / 2;
    return (
      '<path class="edge ' +
      className +
      '" d="M' +
      x1 +
      " " +
      (fromTop + height / 2) +
      " C" +
      mid +
      " " +
      (fromTop + height / 2) +
      " " +
      mid +
      " " +
      (toTop + height / 2) +
      " " +
      x2 +
      " " +
      (toTop + height / 2) +
      '"/>'
    );
  };
  const body = lanes
    .map((lane, row) => {
      const top = y(row);
      const style = tone(lane);
      const chain = levels(lane.path);
      const steps = [
        node(0, top, "Note", lane.fact ?? "No matching fact", lane.fact ? style : "open"),
        ...chain.map((name, at) => node(at + 1, top, "MeSH", name, style)),
        node(middle + 1, top, lane.kind === "exc" ? "Exclusion" : "Rule", mark(lane) + " " + lane.rule, style),
      ];
      const links = [...Array(chain.length).keys()].map((at) => edge(at, top, at + 1, top, style));
      links.push(edge(chain.length, top, middle + 1, top, style), edge(middle + 1, top, middle + 2, verdictY, style));
      return links.join("") + steps.join("");
    })
    .join("");
  const label = badges[state] + ". " + lanes.length + " rules traced from the note to the verdict.";
  return (
    '<figure class="decision-graph"><h3>How Ariadne decided</h3>' +
    '<svg role="img" aria-label="' +
    esc(label) +
    '" viewBox="0 0 ' +
    (pad * 2 + columns * width + (columns - 1) * gapX) +
    " " +
    total +
    '">' +
    body +
    node(middle + 2, verdictY, "Verdict", badges[state], "verdict " + state) +
    '</svg><p class="legend mono"><span class="bad">✕ blocks</span><span class="open">? open</span><span>✓ clear</span></p>' +
    (all.length > lanes.length
      ? '<p class="caption">' + (all.length - lanes.length) + " more rules are listed below.</p>"
      : "") +
    (everything.length > all.length
      ? '<p class="caption">' + (everything.length - all.length) + " other rules are not mentioned in the note.</p>"
      : "") +
    "</figure>"
  );
}

/** One fact the rehearsal graph lets you change, with the rule that depends on it. */
interface RehearseRow {
  concept: string;
  name: string;
  note: string;
  mode?: "has" | "denies";
  rule: string;
  kind?: "inc" | "exc";
  value: string;
}

const rehearsalModes = [
  ["note", "As noted"],
  ["has", "Has"],
  ["denies", "Denies"],
] as const;

/**
 * The rehearsal as a graph. Every fact node carries a three-way switch (as noted, has, denies); the rule and
 * verdict nodes redraw with the effect, and the verdict says what it was before.
 */
function rehearsalGraph(rows: readonly RehearseRow[], before: Verdict["state"], after: Verdict["state"]): string {
  const factW = 208;
  const ruleW = 236;
  const verdictW = 164;
  const height = 76;
  const gapX = 44;
  const gapY = 12;
  const pad = 8;
  const ruleX = pad + factW + gapX;
  const verdictX = ruleX + ruleW + gapX;
  const total = pad * 2 + rows.length * height + (rows.length - 1) * gapY;
  const verdictH = 68;
  const verdictY = (total - verdictH) / 2;
  const clip = (text: string, n: number) => (text.length > n ? text.slice(0, n - 1) + "…" : text);
  const tone = ({ value, kind }: RehearseRow) =>
    value === "unknown" ? "open" : (kind === "exc") === (value === "false") ? "ok" : "bad";
  const mark = (row: RehearseRow) => ({ bad: "✕", open: "?", ok: "✓" })[tone(row)];
  const segment = (row: RehearseRow, top: number, index: number) => {
    const [mode, label] = rehearsalModes[index];
    const on = (row.mode ?? "note") === mode;
    const x = pad + 12 + index * 64;
    return (
      '<g class="seg' +
      (on ? " on" : "") +
      '" role="button" tabindex="0" aria-pressed="' +
      on +
      '" data-concept="' +
      esc(row.concept) +
      '" data-mode="' +
      mode +
      '" aria-label="' +
      esc(row.name + ": " + label) +
      '"><rect x="' +
      x +
      '" y="' +
      (top + 50) +
      '" width="58" height="20" rx="10"/>' +
      '<text x="' +
      (x + 29) +
      '" y="' +
      (top + 65) +
      '" text-anchor="middle">' +
      label +
      "</text></g>"
    );
  };
  const body = rows
    .map((row, index) => {
      const top = pad + index * (height + gapY);
      const style = tone(row);
      const mid = top + 32;
      const link = (from: number, to: number, toMid: number) =>
        '<path class="edge ' +
        style +
        '" d="M' +
        from +
        " " +
        mid +
        " C" +
        (from + to) / 2 +
        " " +
        mid +
        " " +
        (from + to) / 2 +
        " " +
        toMid +
        " " +
        to +
        " " +
        toMid +
        '"/>';
      return (
        link(pad + factW, ruleX, mid) +
        link(ruleX + ruleW, verdictX, verdictY + verdictH / 2) +
        '<g class="node fact' +
        (row.mode ? " set" : "") +
        '"><rect x="' +
        pad +
        '" y="' +
        top +
        '" width="' +
        factW +
        '" height="' +
        height +
        '" rx="10"/>' +
        '<text class="k" x="' +
        (pad + 12) +
        '" y="' +
        (top + 14) +
        '">Fact</text><text class="name" x="' +
        (pad + 12) +
        '" y="' +
        (top + 31) +
        '">' +
        esc(clip(row.name, 26)) +
        '</text><text class="k" x="' +
        (pad + 12) +
        '" y="' +
        (top + 44) +
        '">' +
        esc(clip(row.note, 34)) +
        "</text>" +
        rehearsalModes.map((_, at) => segment(row, top, at)).join("") +
        "</g>" +
        '<g class="node ' +
        style +
        '"><title>' +
        esc(row.rule) +
        '</title><rect x="' +
        ruleX +
        '" y="' +
        top +
        '" width="' +
        ruleW +
        '" height="' +
        height +
        '" rx="10"/><text class="k" x="' +
        (ruleX + 12) +
        '" y="' +
        (top + 14) +
        '">' +
        (row.kind === "exc" ? "Exclusion" : "Rule") +
        '</text><text class="name" x="' +
        (ruleX + 12) +
        '" y="' +
        (top + 36) +
        '">' +
        esc(mark(row) + " " + clip(row.rule, 26)) +
        "</text></g>"
      );
    })
    .join("");
  const changed = before !== after;
  const verdict =
    '<g class="node verdict ' +
    after +
    (changed ? " changed" : "") +
    '"><rect x="' +
    verdictX +
    '" y="' +
    verdictY +
    '" width="' +
    verdictW +
    '" height="' +
    verdictH +
    '" rx="10"/><text class="k" x="' +
    (verdictX + 12) +
    '" y="' +
    (verdictY + 16) +
    '">Verdict</text><text class="name" x="' +
    (verdictX + 12) +
    '" y="' +
    (verdictY + 38) +
    '">' +
    esc(badges[after]) +
    "</text>" +
    (changed
      ? '<text class="k" x="' + (verdictX + 12) + '" y="' + (verdictY + 56) + '">was ' + esc(badges[before]) + "</text>"
      : "") +
    "</g>";
  return (
    '<figure class="decision-graph rehearsal-graph"><svg role="group" aria-label="Rehearsal graph. Each fact has a switch: as noted, has, denies." viewBox="0 0 ' +
    (verdictX + verdictW + pad) +
    " " +
    total +
    '">' +
    body +
    verdict +
    "</svg></figure>"
  );
}

function downloadCalendar(date: string) {
  const day = date.replaceAll("-", "");
  const data = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ariadne//Rule review//EN",
    "BEGIN:VEVENT",
    "UID:ariadne-rule-review-" + day,
    "DTSTAMP:" + day + "T000000Z",
    "DTSTART;VALUE=DATE:" + day,
    "SUMMARY:Review trial eligibility",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([data], { type: "text/calendar" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "ariadne-review.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** State the gate outcome with its significance so a point-estimate pass is not read as a proven win. */
function gateSummary({ gateB, comparisons }: typeof benchmark): string {
  const excluded = comparisons.excludedVsKeyword.p;
  const ndcg = comparisons.ndcgVsExact.p;
  if (!gateB.passed) return "Gate B <strong>failed</strong> on the current development re-ranking.";
  if (excluded < 0.05 && ndcg < 0.05) return "Gate B <strong>passed</strong> on the current development re-ranking.";
  return (
    "Gate B was <strong>met on point estimates only</strong>. The paired differences are not both statistically significant (Excluded@10 versus BM25 p = " +
    excluded.toFixed(3) +
    ", NDCG@10 versus exact matching p = " +
    ndcg.toFixed(3) +
    ")."
  );
}

/** Page links for a list: previous, a window of page numbers, next. */
function pager(page: number, pageCount: number, total: number): string {
  const numbers = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((n) => n >= 1 && n <= pageCount)
    .sort((a, b) => a - b);
  const link = (n: number, label: string, current = false) =>
    '<button type="button" data-page="' +
    n +
    '"' +
    (current ? ' aria-current="page"' : "") +
    (label !== String(n)
      ? ' aria-label="' + (label === "←" ? "Previous page" : "Next page") + '"'
      : ' aria-label="Page ' + n + '"') +
    ">" +
    label +
    "</button>";
  return (
    '<p class="caption">Showing ' +
    ((page - 1) * PAGE_SIZE + 1) +
    "–" +
    Math.min(page * PAGE_SIZE, total) +
    " of " +
    total +
    '</p><div class="pages">' +
    (page > 1 ? link(page - 1, "←") : "") +
    numbers
      .map(
        (n, index) =>
          (index && n - numbers[index - 1] > 1 ? '<span aria-hidden="true">…</span>' : "") +
          link(n, String(n), n === page),
      )
      .join("") +
    (page < pageCount ? link(page + 1, "→") : "") +
    "</div>"
  );
}

/** Show one tab of a tablist and hide the panels of its siblings. */
function selectTab(tab: HTMLElement) {
  for (const other of tab.closest("[role=tablist]")?.querySelectorAll<HTMLElement>("[role=tab]") ?? []) {
    const active = other === tab;
    other.setAttribute("aria-selected", String(active));
    other.tabIndex = active ? 0 : -1;
    const panel = document.getElementById(other.getAttribute("aria-controls") ?? "");
    if (panel) panel.hidden = !active;
  }
}

/** Render panels as a segmented tablist, keeping the tab that was open before a re-render. */
function renderTabs(container: HTMLElement, prefix: string, panels: readonly (readonly [string, string])[]) {
  const open = container.querySelector<HTMLElement>("[role=tab][aria-selected=true]")?.dataset.tab;
  const index = Math.max(
    0,
    panels.findIndex(([title]) => title === open),
  );
  container.innerHTML =
    '<div class="tabs" role="tablist" aria-label="' +
    esc(prefix) +
    '">' +
    panels
      .map(
        ([title], at) =>
          '<button class="tab" role="tab" type="button" id="' +
          prefix +
          "-tab-" +
          at +
          '" data-tab="' +
          esc(title) +
          '" aria-controls="' +
          prefix +
          "-panel-" +
          at +
          '" aria-selected="' +
          (at === index) +
          '" tabindex="' +
          (at === index ? 0 : -1) +
          '">' +
          esc(title) +
          "</button>",
      )
      .join("") +
    "</div>" +
    panels
      .map(
        ([, html], at) =>
          '<div role="tabpanel" id="' +
          prefix +
          "-panel-" +
          at +
          '" aria-labelledby="' +
          prefix +
          "-tab-" +
          at +
          '"' +
          (at === index ? "" : " hidden") +
          '><div class="card">' +
          html +
          "</div></div>",
      )
      .join("");
}

function renderEvidence(seed?: DemoSeed) {
  const rows = benchmark.methods
    .map(
      ({ name, mean }) =>
        "<tr><td>" +
        esc(name) +
        "</td><td data-number>" +
        mean.ndcg10.toFixed(3) +
        "</td><td data-number>" +
        mean.excluded10.toFixed(3) +
        "</td></tr>",
    )
    .join("");
  const aura = seed?.auraDiff;
  const formatCount = (n: number) => n.toLocaleString("en-US");
  const registryChanges = aura
    ? '<ul class="registry-changes">' +
      (
        [
          ["Added to the compared slice", aura.added],
          ["Changed in the compared slice", aura.changed],
          ["Absent from the current condition slice", aura.outsideSlice],
        ] as const
      )
        .map(
          ([label, ids]) =>
            "<li>" +
            label +
            " <code>" +
            formatCount(ids.length) +
            "</code>" +
            (ids.length ? "<p><code>" + ids.map(esc).join(", ") + "</code></p>" : "") +
            "</li>",
        )
        .join("") +
      "</ul>"
    : "<p>Compare two verified Aura captures of the same MeSH condition to see changes here.</p>";
  renderTabs($("evidence-results"), "evidence", [
    [
      "Benchmark",
      "<h2>NIST 2021 development benchmark</h2><p>" +
        gateSummary(benchmark) +
        " The earlier audited ranking failed Gate B.</p>" +
        '<table><thead><tr><th scope="col">Method</th><th scope="col" data-number>NDCG@10</th>' +
        '<th scope="col" data-number>Excluded@10</th></tr></thead><tbody>' +
        rows +
        "</tbody></table>" +
        "<h2>Patient reader</h2><p>The spent WP4 reader gate " +
        (readerGate.gate.passed ? "passed" : "failed") +
        ". Separately, dev2 strict recall was <code>" +
        (reader.strict.recall * 100).toFixed(2) +
        "%</code> on AI-drafted reference labels, not clinician-reviewed.</p>" +
        "<h2>Chia</h2><p>Deterministic projected entity F1 <code>" +
        chia.deterministic.entities.f1.toFixed(3) +
        "</code>. Model evaluation is pending.</p>",
    ],
    [
      "Locked out",
      "<h2>Locked out in the historical snapshot</h2><p>" +
        esc(lockedout.heading ?? lockedout.condition) +
        " · " +
        formatCount(lockedout.conditionTrials) +
        " trials · " +
        formatCount(lockedout.topicsInScope) +
        " in-scope development notes</p>" +
        '<dl class="evidence-counts">' +
        (
          [
            ["Patient–trial pairs", lockedout.conditionPairs],
            ["Eligible", lockedout.counts.eligible],
            ["Needs checking", lockedout.counts.needs_checking],
            ["Ruled out", lockedout.counts.ruled_out],
          ] as const
        )
          .map(([label, count]) => "<div><dt>" + label + "</dt><dd><code>" + formatCount(count) + "</code></dd></div>")
          .join("") +
        "</dl><h3>Most frequent matched exclusions</h3><ol>" +
        lockedout.exclusionsByConcept
          .slice(0, 5)
          .map(({ heading, pairs }) => "<li>" + esc(heading) + " <code>" + formatCount(pairs) + "</code> pairs</li>")
          .join("") +
        '</ol><p class="caption">' +
        esc(lockedout.caveat) +
        "</p>",
    ],
    [
      "What’s new",
      "<h2>What’s new from Aura</h2>" +
        registryChanges +
        '<p><a href="https://trec.nist.gov/data/trials.html">NIST Clinical Trials track</a> · ' +
        '<a href="https://www.nlm.nih.gov/mesh/">NLM MeSH</a> · ' +
        '<a href="https://doi.org/10.6084/m9.figshare.11855817.v2">Chia reference data</a></p>',
    ],
  ]);
}

class AriadneApp extends HTMLElement {
  private readonly worker = new Worker(new URL("ariadne.worker.js", import.meta.url), { type: "module" });
  private seed?: DemoSeed;
  private result?: ReturnType<Engine["match"]>;
  private selected?: string;
  private sampleId?: string;
  private noteStart?: number;
  private offlineReady = false;
  private clinicianView = false;
  private typing?: ReturnType<typeof setTimeout>;
  /** Set when the user asked for results, so the next run opens the trials step. */
  private advance = false;
  /** The home page asked for the first sample before the trial graph finished loading. */
  private trySampleOnLoad = false;
  /** A trial has been opened since the note last changed. */
  private opened = false;
  /** The page each verdict list is on, by panel id. */
  private pages = new Map<string, number>();
  /** Facts being tried on the Rehearse tab, by concept. */
  private readonly rehearsed = new Map<string, "has" | "denies">();
  private rehearsal?: ReturnType<Engine["match"]>;
  /** At this width the trial list sits beside the workspace, so Trials is not a tab. */

  connectedCallback() {
    this.worker.onmessage = ({ data }: MessageEvent<Answer>) => this.handle(data);
    this.worker.onerror = () => this.handle({ type: "error", message: "The local graph worker could not start." });
    this.send({ type: "boot" });
    $<HTMLInputElement>("ref-date").value = SNAPSHOT_REFERENCE_DATE;
    this.screeningDate();
    $("run").addEventListener("click", () => {
      this.advance = true;
      this.runNote();
    });
    this.addEventListener("click", ({ target }) => {
      const tab = target instanceof Element ? target.closest<HTMLElement>("[role=tab]") : null;
      if (!tab) return;
      selectTab(tab);
      if (tab.dataset.verdict) this.applyFilter(true);
    });
    this.addEventListener("keydown", (event) => {
      const tab = event.target instanceof Element ? event.target.closest<HTMLElement>("[role=tab]") : null;
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!tab || !step) return;
      const tabs = [...(tab.closest("[role=tablist]")?.querySelectorAll<HTMLElement>("[role=tab]") ?? [])];
      const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      selectTab(next);
      next.focus();
      if (next.dataset.verdict) this.applyFilter(true);
    });
    const tryFact = (target: EventTarget | null) => {
      const choice = target instanceof Element ? target.closest<SVGElement>("[data-mode]") : null;
      const concept = choice?.dataset.concept;
      const mode = choice?.dataset.mode;
      if (!concept) return;
      if (mode === "has" || mode === "denies") this.rehearsed.set(concept, mode);
      else this.rehearsed.delete(concept);
      this.rehearse();
    };
    $("rehearse-graph").addEventListener("click", ({ target }) => tryFact(target));
    $("summary").addEventListener("click", ({ target }) => {
      const button = target instanceof Element ? target.closest<HTMLButtonElement>("button") : null;
      if (button?.dataset.goto) selectTab($(button.dataset.goto));
      if (button?.dataset.tryAll) {
        this.rehearsed.clear();
        for (const [concept, mode] of JSON.parse(button.dataset.tryAll) as [string, "has" | "denies"][])
          this.rehearsed.set(concept, mode);
        this.rehearse();
        selectTab($("tab-rehearse"));
        return;
      }
      const concept = button?.dataset.tryConcept;
      const mode = button?.dataset.tryMode;
      if (!concept || (mode !== "has" && mode !== "denies")) return;
      this.rehearsed.clear();
      this.rehearsed.set(concept, mode);
      this.rehearse();
      selectTab($("tab-rehearse"));
    });
    $("closest").addEventListener("click", ({ target }) => {
      const id = target instanceof Element ? target.closest<HTMLElement>("[data-closest]")?.dataset.closest : undefined;
      if (id) this.explain(id);
    });
    $("trial-nav").addEventListener("click", ({ target }) => {
      const id =
        target instanceof Element ? target.closest<HTMLElement>("[data-nav-trial]")?.dataset.navTrial : undefined;
      if (id) this.explain(id);
    });
    $("rehearse-graph").addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      tryFact(event.target);
    });
    for (const button of this.querySelectorAll<HTMLButtonElement>("[data-step]"))
      button.addEventListener("click", () => this.setStep(button.dataset.step as "note" | "trials" | "trial"));
    $("rehearse-reset").addEventListener("click", () => {
      this.rehearsed.clear();
      this.rehearse();
    });
    this.initializeAsk();
    $("date-slider").addEventListener("input", () => {
      this.screeningDate();
      clearTimeout(this.typing);
      this.typing = setTimeout(() => this.runNote(), 120);
    });
    $("date-slider").addEventListener("change", () => this.runNote());
    $("ref-date").addEventListener("change", () => this.runNote(false));
    $("for-me").addEventListener("click", () => this.setAudience(false));
    $("for-doctor").addEventListener("click", () => this.setAudience(true));
    $("print-trials").addEventListener("click", () => window.print());
    $("trial-filter").addEventListener("input", () => this.applyFilter());
    $("condition-filter").addEventListener("change", () => this.applyFilter());
    $("phase-filter").addEventListener("change", () => this.applyFilter());
    $("pager").addEventListener("click", ({ target }) => {
      const page = Number(target instanceof Element ? target.closest<HTMLElement>("[data-page]")?.dataset.page : NaN);
      const panel = $("ranked").querySelector<HTMLElement>("[role=tabpanel]:not([hidden])");
      if (!page || !panel) return;
      this.pages.set(panel.id, page);
      this.applyFilter(true);
      $("results-title").scrollIntoView({ block: "start" });
    });
    document.querySelector("[data-try-sample]")?.addEventListener("click", () => {
      const first = this.seed?.cases[0]?.id;
      if (!first) this.trySampleOnLoad = true;
      else this.selectSample(first);
    });
    document.querySelector("[data-new-note]")?.addEventListener("click", () => {
      const note = $<HTMLTextAreaElement>("note");
      note.value = "";
      note.dispatchEvent(new Event("input"));
      this.setStep("note");
      note.focus();
    });
    $("note").addEventListener("input", () => {
      this.rehearsed.clear();
      this.selected = undefined;
      this.opened = false;
      if (!$<HTMLTextAreaElement>("note").value.trim())
        $("facts").innerHTML =
          '<p class="facts-title">Facts read from the note</p><p class="mute">Facts appear here as you type or paste a note.</p>';
      this.selectSample();
      this.noteStart ??= performance.now();
      clearTimeout(this.typing);
      this.typing = setTimeout(() => this.runNote(), 350);
    });
    $("note").addEventListener("paste", () => {
      this.noteStart = performance.now();
    });
    $("claim-note").addEventListener("input", () => {
      this.noteStart ??= performance.now();
    });
    $("claim-example").addEventListener("click", () => {
      const [first, second] = this.seed?.cases ?? [];
      if (!first) return;
      $<HTMLTextAreaElement>("claim-note").value = first.text;
      $<HTMLTextAreaElement>("answer").value =
        (first.focusTrial ?? "") +
        " is eligible for this patient. " +
        (second?.focusTrial ?? "") +
        " is ruled out. NCT99999999 is eligible. She had a myocardial infarction.";
      $("check").click();
    });
    $("claim-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.send({
        type: "claims",
        text: $<HTMLTextAreaElement>("answer").value,
        note: $<HTMLTextAreaElement>("claim-note").value,
        date: $<HTMLInputElement>("ref-date").value,
      });
    });
    $("trial-select").addEventListener("change", () => this.runTeam());
    addEventListener("hashchange", () => this.navigate());
    addEventListener("online", () => this.connection());
    addEventListener("offline", () => this.connection());
    const counter = new PerformanceObserver(() => {
      if (this.noteStart === undefined) return;
      const requests = performance
        .getEntriesByType("resource")
        .filter(({ startTime }) => startTime >= (this.noteStart ?? 0)).length;
      $("network").textContent =
        requests === 0
          ? "Private: nothing leaves this device"
          : requests + (requests === 1 ? " network request" : " network requests") + " since your note";
      $("network").toggleAttribute("data-request", requests > 0);
    });
    counter.observe({ type: "resource", buffered: true });
    renderEvidence();
    this.navigate();
    this.registerOffline();
  }

  private send(request: DemoRequest) {
    this.worker.postMessage(request);
  }

  private navigate() {
    const route = location.hash.slice(1);
    const view = ["patient", "claims", "team", "evidence"].includes(route) ? route : "home";
    for (const screen of this.querySelectorAll<HTMLElement>(".screen")) screen.hidden = screen.id !== view;
    for (const link of this.querySelectorAll<HTMLAnchorElement>("nav a:not(.brand)")) {
      if (link.hash === "#" + view) {
        link.setAttribute("aria-current", "page");
        $("crumb").textContent = link.querySelector("span")?.textContent ?? "";
      } else link.removeAttribute("aria-current");
    }
    if (view === "team") this.runTeam();
  }

  private connection() {
    $("offline").textContent = !navigator.onLine
      ? "You are offline"
      : this.offlineReady
        ? "Works offline"
        : "Saving for offline use…";
  }

  private registerOffline() {
    if (!("serviceWorker" in navigator)) {
      $("offline").textContent = "Offline cache unavailable";
      return;
    }
    void navigator.serviceWorker
      .register("sw.js")
      .then(async () => {
        await navigator.serviceWorker.ready;
        this.offlineReady = true;
        this.connection();
      })
      .catch(() => {
        $("offline").textContent = "Offline cache unavailable";
      });
  }

  private screeningDate(): string | undefined {
    const base = utcEpochDay($<HTMLInputElement>("ref-date").value);
    if (!Number.isFinite(base)) return;
    const slider = $<HTMLInputElement>("date-slider");
    const asOf = dateFromEpochDay(Math.min(base + slider.valueAsNumber, utcEpochDay("9999-12-31")))
      .toISOString()
      .slice(0, 10);
    $("screening-date").textContent = asOf;
    slider.setAttribute("aria-valuetext", asOf);
    return asOf;
  }

  private setAudience(forDoctor: boolean) {
    this.clinicianView = forDoctor;
    $("for-me").setAttribute("aria-pressed", String(!forDoctor));
    $("for-doctor").setAttribute("aria-pressed", String(forDoctor));
    if (this.result) this.renderResults(this.result);
  }

  private runNote(useSample = true) {
    const text = $<HTMLTextAreaElement>("note").value.trim();
    const date = $<HTMLInputElement>("ref-date");
    if (!this.seed || !text || !date.validity.valid) {
      this.advance = false;
      if (!text) $<HTMLTextAreaElement>("note").focus();
      return;
    }
    const asOf = this.screeningDate();
    this.noteStart ??= performance.now();
    clearTimeout(this.typing);
    if (useSample && this.sampleId && date.value === SNAPSHOT_REFERENCE_DATE)
      this.send({ type: "case", id: this.sampleId, asOf });
    else this.send({ type: "match", text, date: date.value, asOf });
  }

  private handle(message: Answer) {
    switch (message.type) {
      case "ready":
        this.seed = message.seed;
        this.initialize(message.seed);
        break;
      case "result":
        this.result = message.result;
        this.renderResults(message.result);
        break;
      case "rehearsal":
        this.renderRehearsal(message.result);
        break;
      case "routes":
        if (this.selected === message.trial) this.renderRoutes(message.trial, message.routes);
        break;
      case "claims":
        this.renderClaims(message.checks);
        break;
      case "team":
        if ($<HTMLSelectElement>("trial-select").value === message.trial) this.renderTeam(message.result);
        break;
      case "error":
        $("status").textContent = message.message;
        for (const id of ["claim-results", "team-results"]) $(id).textContent = message.message;
        break;
    }
  }

  private initialize(seed: DemoSeed) {
    $("status").textContent = seed.source;
    const stat = (id: string, value: number) => ($(id).textContent = value.toLocaleString("en-US"));
    stat("stat-trials", seed.trials.length);
    stat("stat-rules", seed.rules.length);
    stat("stat-concepts", seed.concepts.length);
    stat("stat-broader", seed.broader.length);
    stat("stat-cases", seed.cases.length);
    $<HTMLButtonElement>("run").disabled = false;
    $<HTMLButtonElement>("check").disabled = false;
    const cases = $("cases");
    seed.cases.forEach(({ id, label }, index) => {
      const button = document.createElement("button");
      button.textContent = label?.replace(/^Synthetic case · /, "") ?? "Sample case " + (index + 1);
      button.dataset.case = id;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => this.selectSample(id));
      cases.append(button);
    });
    const select = $<HTMLSelectElement>("trial-select");
    for (const trial of seed.trials) select.add(new Option(trial.title, trial.id));
    if (seed.teamTrial) select.value = seed.teamTrial;
    select.disabled = false;
    if (this.trySampleOnLoad && seed.cases[0]) this.selectSample(seed.cases[0].id);
    this.trySampleOnLoad = false;
    renderEvidence(seed);
    this.navigate();
  }

  /** The patient screen is three steps: the note, the trials found for it, and one trial in detail. */
  private setStep(step: "note" | "trials" | "trial") {
    $("step-note").hidden = step !== "note";
    $("results").hidden = step !== "trials";
    $("trial-step").hidden = step !== "trial";
    $("wording").hidden = step === "note";
    for (const button of this.querySelectorAll<HTMLButtonElement>("[data-step]")) {
      if (button.dataset.step === step) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    this.updateStepper();
    window.scrollTo({ top: 0 });
  }

  /** A later step opens once there is something to show in it. */
  private updateStepper() {
    $<HTMLButtonElement>("step-trials-button").disabled = !this.result;
    $<HTMLButtonElement>("step-trial-button").disabled = !this.opened;
  }

  private selectSample(id?: string) {
    if (!id && !this.sampleId) return;
    this.sampleId = id;
    for (const button of $("cases").querySelectorAll<HTMLButtonElement>("button"))
      button.setAttribute("aria-pressed", String(button.dataset.case === id));
    const sample = this.seed?.cases.find((entry) => entry.id === id);
    if (!sample) return;
    this.selected = sample.focusTrial;
    clearTimeout(this.typing);
    $<HTMLTextAreaElement>("note").value = sample.text;
    $<HTMLInputElement>("ref-date").value = SNAPSHOT_REFERENCE_DATE;
    $<HTMLInputElement>("date-slider").value = "0";
    this.screeningDate();
    this.send({ type: "case", id: sample.id });
  }

  /** Hide the trial rows that do not contain every word typed in the filter box. */
  /** Apply the word, condition and phase filters, count what is left in each verdict list and show one page of it. */
  private applyFilter(keepPages = false) {
    if (!keepPages) this.pages.clear();
    const words = $<HTMLInputElement>("trial-filter").value.toLowerCase().split(/\s+/).filter(Boolean);
    const group = $<HTMLSelectElement>("condition-filter").value;
    const phase = $<HTMLSelectElement>("phase-filter").value;
    const filtered = Boolean(words.length || group || phase);
    const matches = (row: HTMLTableRowElement) =>
      words.every((word) => (row.textContent ?? "").toLowerCase().includes(word)) &&
      (!group || (row.dataset.groups ?? "").split(" ").includes(group)) &&
      (!phase || row.dataset.phase === phase);
    $("pager").replaceChildren();
    for (const panel of $("ranked").querySelectorAll<HTMLElement>("[role=tabpanel]")) {
      const rows = [...panel.querySelectorAll<HTMLTableRowElement>("tbody tr")];
      const kept = rows.filter(matches);
      const pageCount = Math.max(1, Math.ceil(kept.length / PAGE_SIZE));
      const page = Math.min(this.pages.get(panel.id) ?? 1, pageCount);
      this.pages.set(panel.id, page);
      for (const row of rows) row.hidden = true;
      for (const row of kept.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)) row.hidden = false;
      const state = panel.id.replace("verdict-panel-", "");
      $("count-" + state).textContent = String(kept.length);
      if (!panel.hidden) {
        $("filter-count").textContent =
          filtered && !kept.length
            ? "No trials match these filters."
            : filtered
              ? kept.length + " of " + rows.length + " trials match."
              : "";
        if (kept.length > PAGE_SIZE) $("pager").innerHTML = pager(page, pageCount, kept.length);
      }
    }
  }

  private renderResults({ ranking, verdicts, patient }: ReturnType<Engine["match"]>) {
    const concepts = new Map(this.seed?.concepts.map(([id, name]) => [id, name]));
    const exclusions = new Map(this.seed?.rules.filter(({ kind }) => kind === "exc").map(({ id, text }) => [id, text]));
    const shownFacts = new Map(
      patient.facts.map((fact) => [JSON.stringify([fact.concept, fact.certainty, fact.value, fact.when]), fact]),
    );
    const noteText = $<HTMLTextAreaElement>("note").value.trim().replace(/\s+/g, " ");
    $("note-excerpt").textContent = "Note: " + (noteText.length > 160 ? noteText.slice(0, 159) + "…" : noteText);
    $("facts").innerHTML =
      '<p class="facts-title">Facts read from the note</p>' +
      (shownFacts.size
        ? '<ul class="chips">' +
          [...shownFacts.values()]
            .map(
              (fact) =>
                "<li>" +
                esc(concepts.get(fact.concept) ?? fact.concept) +
                ' <span class="caption">' +
                esc(fact.certainty) +
                "</span>" +
                (fact.value ? " <code>" + esc(fact.value.v + " " + fact.value.unit) + "</code>" : "") +
                (fact.when?.at ? " <code>" + esc(fact.when.at) + "</code>" : "") +
                "</li>",
            )
            .join("") +
          "</ul>"
        : "<p>No supported clinical facts were found.</p>");
    const cards = ranking.flatMap((row) => {
      const trial = this.seed?.trials.find((t) => t.id === row.trial);
      const verdict = verdicts.find((item) => item.trial === row.trial);
      if (!trial || !verdict) return [];
      const decisive =
        verdict.state === "ruled_out"
          ? verdict.rules.find(({ rule, value }) => value === "true" && exclusions.has(rule))
          : undefined;
      const firstProof = verdict.rules.find(({ value }) => value === "unknown")?.proof ?? verdict.rules[0]?.proof;
      const reason =
        verdict.demographics?.find(({ value }) => value === "false")?.reason ??
        verdict.demographics?.find(({ value }) => value === "unknown")?.reason ??
        (firstProof && (this.clinicianView ? firstProof.reason : plainProof(firstProof)));
      const why = decisive
        ? "Exclusion <code>" +
          esc(decisive.rule) +
          " · " +
          esc(exclusions.get(decisive.rule) ?? decisive.proof.atom.span) +
          "</code>"
        : esc(reason ?? "");
      const meta = [
        trial.id,
        trial.conditionsText && clip(trial.conditionsText, 60),
        [ageRange(trial), trial.sex, trial.phase].filter(Boolean).join(" · "),
        trial.status && (this.seed?.snapshotDate ? trial.status + " in 2021" : trial.status),
      ]
        .filter(Boolean)
        .join(" · ");
      const details = '<td class="why">' + why + "</td>";
      const about = (trial.conditionsText ?? "") + " " + trial.title;
      const groups = conditionGroups.flatMap(([key, , pattern]) => (pattern.test(about) ? [key] : [])).join(" ");
      return [
        { state: verdict.state, id: trial.id, title: trial.title, meta, details, groups, phase: trial.phase ?? "" },
      ];
    });
    const columns = ["Why"];
    const table = (rows: typeof cards, withVerdict: boolean) =>
      '<table class="trial-table"><thead><tr><th>Trial</th>' +
      (withVerdict ? "<th>Verdict</th>" : "") +
      columns.map((name) => "<th>" + name + "</th>").join("") +
      "</tr></thead><tbody>" +
      rows
        .map(
          (card) =>
            '<tr data-groups="' +
            esc(card.groups) +
            '" data-phase="' +
            esc(card.phase) +
            '"><th scope="row"><button class="trial-card" type="button" data-trial="' +
            esc(card.id) +
            '">' +
            esc(card.title) +
            '</button><p class="meta">' +
            esc(card.meta) +
            "</p></th>" +
            (withVerdict ? "<td>" + badge(card.state) + "</td>" : "") +
            card.details +
            "</tr>",
        )
        .join("") +
      "</tbody></table>";
    const empty = {
      eligible: "No trial is fully matched by this note.",
      needs_checking: "No trial is waiting for more information.",
      ruled_out: "No trial is ruled out by this note.",
    };
    for (const state of ["eligible", "needs_checking", "ruled_out"] as const) {
      const rows = cards.filter((card) => card.state === state);
      $("list-" + state).innerHTML = rows.length ? table(rows, false) : '<p class="mute">' + empty[state] + "</p>";
      $("count-" + state).textContent = String(rows.length);
    }
    $("list-all").innerHTML = cards.length ? table(cards, true) : '<p class="mute">No trials to show.</p>';
    $("count-all").textContent = String(cards.length);
    const fill = (id: string, any: string, options: [string, string, number][]) => {
      const select = $<HTMLSelectElement>(id);
      const chosen = select.value;
      select.innerHTML =
        '<option value="">' +
        any +
        "</option>" +
        options
          .filter(([, , count]) => count)
          .map(
            ([value, label, count]) => '<option value="' + esc(value) + '">' + esc(label) + " (" + count + ")</option>",
          )
          .join("");
      select.value = options.some(([value]) => value === chosen) ? chosen : "";
    };
    fill(
      "condition-filter",
      "All conditions",
      conditionGroups.map(([key, label]) => [
        key,
        label,
        cards.filter(({ groups }) => groups.split(" ").includes(key)).length,
      ]),
    );
    const phases = [...new Set(cards.map(({ phase }) => phase).filter(Boolean))].sort();
    fill(
      "phase-filter",
      "Any phase",
      phases.map((phase) => [phase, phase, cards.filter((card) => card.phase === phase).length]),
    );
    this.applyFilter();
    const names = new Map(this.seed?.concepts.map(([id, name]) => [id, name]));
    const counts = { eligible: 0, needs_checking: 0, ruled_out: 0 };
    for (const { state } of verdicts) counts[state] += 1;
    const open = openFacts(verdicts, names);
    const titles = this.trialTitles();
    const closest = verdicts
      .filter(({ state }) => state === "needs_checking")
      .map(({ trial, rules }) => ({ trial, open: rules.filter(({ value }) => value === "unknown").length }))
      .sort((a, b) => a.open - b.open || a.trial.localeCompare(b.trial))
      .slice(0, 3);
    $("closest").innerHTML = closest.length
      ? '<p class="eyebrow">Closest to eligible</p><ul>' +
        closest
          .map(
            ({ trial, open }) =>
              '<li><button type="button" data-closest="' +
              esc(trial) +
              '"><strong>' +
              open +
              (open === 1 ? " question" : " questions") +
              " away</strong><span>" +
              esc(clip(titles.get(trial) ?? trial, 70)) +
              "</span><code>" +
              esc(trial) +
              "</code></button></li>",
          )
          .join("") +
        '</ul><p class="caption">Nothing rules the patient out of these. Answer their open rules and they become eligible.</p>'
      : "";
    $("overview").innerHTML = open.length
      ? '<p class="eyebrow">Ask about these next</p><ul class="open-facts" title="The note says nothing about these, and they keep the most trials open">' +
        open
          .map(({ name, trials }) => "<li><strong>" + esc(name) + "</strong> open in " + trials + " trials</li>")
          .join("") +
        "</ul>"
      : "";
    $("note-excerpt").textContent =
      verdicts.length +
      " trials checked against the note: " +
      counts.eligible +
      " eligible, " +
      counts.needs_checking +
      " need checking, " +
      counts.ruled_out +
      " ruled out.";
    for (const button of $("ranked").querySelectorAll<HTMLButtonElement>("[data-trial]"))
      button.addEventListener("click", () => this.explain(button.dataset.trial ?? ""));
    const studies = new Map(this.seed?.trials.map(({ id, title }) => [id, title]));
    const shortlist = ranking
      .flatMap(({ trial, state }) => (state && state !== "ruled_out" ? [{ trial, state }] : []))
      .slice(0, 5);
    $("print-shortlist").innerHTML =
      "<h1>Trial shortlist</h1><p>Screened on <code>" +
      esc(patient.refDate) +
      "</code></p>" +
      (shortlist.length
        ? "<ol>" +
          shortlist
            .map(
              ({ trial, state }) =>
                "<li>" +
                esc(studies.get(trial) ?? trial) +
                " <code>" +
                esc(trial) +
                "</code><p>" +
                badge(state) +
                "</p></li>",
            )
            .join("") +
          "</ol>"
        : "<p>No eligible trials or trials needing checks appeared in this shortlist.</p>") +
      '<p class="caption">' +
      disclaimer +
      "</p>";
    $<HTMLButtonElement>("print-trials").disabled = false;
    const pick = verdicts.some(({ trial }) => trial === this.selected) ? this.selected : ranking[0]?.trial;
    if (pick) {
      if (!$("results").querySelector("[data-verdict][aria-selected=true]")) selectTab($("verdict-tab-all"));
      this.applyFilter(true);
      this.explain(pick, false);
      this.rehearse();
    }
    if (this.advance && pick) this.setStep("trials");
    this.advance = false;
    this.updateStepper();
  }

  private ruleViews(): Map<string, RuleView> {
    return new Map((this.seed?.rules ?? []).map(({ id, text, kind }) => [id, { text, kind }]));
  }

  private trialTitles(): Map<string, string> {
    return new Map((this.seed?.trials ?? []).map(({ id, title }) => [id, title]));
  }

  /** Re-run the rehearsal for the facts being tried, or show the note as written when there are none. */
  private rehearse() {
    const date = $<HTMLInputElement>("ref-date");
    const names = new Map(this.seed?.concepts.map(([id, name]) => [id, name]));
    if (!this.rehearsed.size || !this.result || !date.validity.valid) {
      this.rehearsal = undefined;
      this.drawRehearsal();
      return;
    }
    const extra = [...this.rehearsed]
      .map(
        ([concept, mode]) =>
          " The patient " + (mode === "has" ? "has " : "denies ") + (names.get(concept) ?? concept) + ".",
      )
      .join("");
    this.send({
      type: "rehearse",
      id: this.sampleId && date.value === SNAPSHOT_REFERENCE_DATE ? this.sampleId : undefined,
      text: $<HTMLTextAreaElement>("note").value,
      extra,
      date: date.value,
      asOf: this.screeningDate(),
    });
  }

  private renderRehearsal(result: ReturnType<Engine["match"]>) {
    if (!this.rehearsed.size || !this.result) return;
    this.rehearsal = result;
    this.drawRehearsal();
  }

  /** Draw the selected trial's rehearsal graph and list the trials whose verdict moves. */
  private drawRehearsal() {
    const base = this.result;
    const trial = this.selected ?? base?.ranking[0]?.trial;
    const before = base?.verdicts.find((entry) => entry.trial === trial);
    const graph = $("rehearse-graph");
    if (!base || !trial || !before) {
      graph.replaceChildren();
      $("rehearse-results").replaceChildren();
      return;
    }
    const after = this.rehearsal?.verdicts.find((entry) => entry.trial === trial) ?? before;
    const names = new Map(this.seed?.concepts.map(([id, name]) => [id, name]));
    const rules = this.ruleViews();
    const seen = new Set<string>();
    const rows: RehearseRow[] = after.rules.flatMap(({ rule, value }, index) => {
      const { concept } = before.rules[index].proof.atom;
      const fact = before.rules[index].proof.fact;
      if (!concept || seen.has(concept)) return [];
      seen.add(concept);
      return [
        {
          concept,
          name: names.get(concept) ?? concept,
          note: fact ? "Note: " + fact.span + " (" + fact.certainty + ")" : "Not in the note",
          mode: this.rehearsed.get(concept),
          rule: rules.get(rule)?.text ?? rule,
          kind: rules.get(rule)?.kind,
          value,
        },
      ];
    });
    const titles = this.trialTitles();
    graph.innerHTML =
      '<p class="caption">Use the switch on each fact to try it as present or absent. The verdict redraws at once.</p>' +
      (rows.length
        ? rehearsalGraph(rows.slice(0, 8), before.state, after.state)
        : "<p>This trial has no fact-based rules to try.</p>");
    if (!this.rehearsal) {
      $("rehearse-results").replaceChildren();
      return;
    }
    const { changed, unchanged } = changes(base.verdicts, this.rehearsal.verdicts);
    const rows2 = changed.map(({ trial: id, from, to }) => {
      const verdict = this.rehearsal?.verdicts.find((entry) => entry.trial === id);
      const reasons = !verdict
        ? []
        : to === "ruled_out"
          ? blockers(verdict, rules)
          : to === "needs_checking"
            ? missing(verdict, rules)
                .slice(0, 2)
                .map((text) => "Still open: " + text)
            : ["Every rule is satisfied."];
      return (
        '<li class="rehearse-row"><p><strong>' +
        esc(titles.get(id) ?? id) +
        "</strong></p><p>" +
        badge(from) +
        ' <span aria-label="becomes">→</span> ' +
        badge(to) +
        '</p><p class="caption">' +
        reasons.map(esc).join("; ") +
        "</p></li>"
      );
    });
    const tried = [...this.rehearsed]
      .map(([concept, mode]) => (names.get(concept) ?? concept) + " (" + (mode === "has" ? "has" : "denies") + ")")
      .join(", ");
    const summary =
      '<p class="rehearse-summary"><strong>You tried:</strong> ' +
      esc(tried) +
      ". " +
      (before.state === after.state
        ? "This trial stays " + esc(badges[after.state]) + "."
        : "<strong>This trial moves from " +
          esc(badges[before.state]) +
          " to " +
          esc(badges[after.state]) +
          ".</strong>") +
      " Rules still open on this trial: " +
      before.rules.filter(({ value }) => value === "unknown").length +
      " → " +
      after.rules.filter(({ value }) => value === "unknown").length +
      "." +
      (before.state === "ruled_out"
        ? " Exclusions met: " +
          before.rules.filter(({ rule, value }) => value === "true" && rules.get(rule)?.kind === "exc").length +
          " → " +
          after.rules.filter(({ rule, value }) => value === "true" && rules.get(rule)?.kind === "exc").length +
          "."
        : "") +
      " " +
      (changed.length
        ? changed.length + " of " + (changed.length + unchanged) + " trials change in all."
        : "No trial in the list depends on this fact, so nothing changes.") +
      "</p>";
    $("rehearse-results").innerHTML =
      summary +
      (changed.length
        ? "<details><summary>See the " +
          changed.length +
          (changed.length === 1 ? " trial that changes" : " trials that change") +
          '</summary><ul class="trial-list">' +
          rows2.join("") +
          "</ul></details>"
        : "") +
      '<p class="caption">The note is unchanged. This rehearsal is not saved.</p>';
  }

  private initializeAsk() {
    const dialog = $<HTMLDialogElement>("ask");
    const input = $<HTMLInputElement>("ask-input");
    const ask = (question: string) => {
      input.value = question;
      const answer = this.result
        ? answerQuestion(question, this.result.verdicts, this.ruleViews(), this.trialTitles())
        : { heading: "Find trials for a note first", items: [] };
      $("ask-answer").innerHTML =
        "<h3>" +
        esc(answer.heading) +
        "</h3>" +
        (answer.items.length
          ? "<ul>" + answer.items.map((item) => "<li>" + esc(item) + "</li>").join("") + "</ul>"
          : "");
    };
    $("ask-suggestions").replaceChildren(
      ...suggestedQuestions.map((question) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = question;
        button.addEventListener("click", () => ask(question));
        return button;
      }),
    );
    $("ask-open").addEventListener("click", () => dialog.showModal());
    const providers = $<HTMLSelectElement>("ai-provider");
    providers.innerHTML = aiProviders
      .map(({ id, label }) => '<option value="' + id + '">' + esc(label) + "</option>")
      .join("");
    const chooseProvider = () => {
      const provider = aiProviders.find(({ id }) => id === providers.value) ?? aiProviders[0];
      const model = $<HTMLInputElement>("ai-model");
      model.value = provider.model;
      model.placeholder = provider.model ? "" : "Type the model name your provider offers";
      $<HTMLInputElement>("ai-key").placeholder =
        provider.id === "ollama" ? "Not needed for a local model" : "Your " + provider.label + " key";
    };
    providers.addEventListener("change", chooseProvider);
    chooseProvider();
    $("ask-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const question = input.value.trim();
      const key = $<HTMLInputElement>("ai-key").value.trim();
      const model = $<HTMLInputElement>("ai-model").value.trim();
      const provider = aiProviders.find(({ id }) => id === $<HTMLSelectElement>("ai-provider").value) ?? aiProviders[0];
      if (!question) return;
      if (!model || (!key && provider.id !== "ollama") || !this.result) return ask(question);
      const names = new Map(this.seed?.concepts.map(([id, name]) => [id, name]));
      const { patient, verdicts } = this.result;
      const context = aiContext({
        facts: patient.facts,
        age: patient.age,
        sex: patient.sex,
        verdicts,
        rules: this.ruleViews(),
        titles: this.trialTitles(),
        names,
        open: this.selected,
      });
      const answer = $("ask-answer");
      answer.innerHTML = '<p class="caption">Asking ' + esc(model) + " through " + esc(provider.label) + "…</p>";
      askAi({ provider, key, model }, question, context)
        .then((text) => {
          answer.innerHTML =
            '<p class="eyebrow">AI answer · ' +
            esc(model) +
            " · " +
            esc(provider.label) +
            '</p><div class="ai-answer">' +
            esc(text).replace(/\n/g, "<br>") +
            '</div><p class="caption">Written by an AI from the graph\u2019s results. Check it against the proofs on the Patient screen.</p>';
        })
        .catch((error: unknown) => {
          answer.innerHTML = "<p>" + esc(error instanceof Error ? error.message : "The AI request failed.") + "</p>";
        });
    });
  }

  /** Mark the open trial in the list. */
  private markSelected() {
    for (const card of $("ranked").querySelectorAll<HTMLElement>("[data-trial]"))
      card.toggleAttribute("aria-current", card.dataset.trial === this.selected);
  }

  private explain(id: string, focus = true) {
    const trial = this.seed?.trials.find((entry) => entry.id === id);
    const verdict = this.result?.verdicts.find((entry) => entry.trial === id);
    if (!trial || !verdict) return;
    this.selected = id;
    const requirements = verdict.demographics?.filter(({ value }) => value !== "true") ?? [];
    const note = $<HTMLTextAreaElement>("note").value;
    const evidence = verdict.rules
      .map((entry) => {
        const compiled = this.seed?.rules.find(({ id }) => id === entry.rule);
        const decisive = verdict.state === "ruled_out" && compiled?.kind === "exc" && entry.value === "true";
        return { ...entry, compiled, decisive };
      })
      .sort((a, b) => Number(b.decisive) - Number(a.decisive));
    $("trial-head").innerHTML =
      '<h2 tabindex="-1" id="proof-title">' +
      esc(trial.title) +
      "</h2><p>" +
      badge(verdict.state) +
      " <code>" +
      esc(trial.id) +
      "</code>" +
      (trial.phase ? ' <span class="caption">' + esc(trial.phase) + "</span>" : "") +
      "</p>";
    $("detail").innerHTML =
      '<p class="caption">' +
      disclaimer +
      "</p>" +
      decisionGraph(
        verdict.state,
        evidence.map(({ value, proof, compiled }) => ({
          value,
          kind: compiled?.kind,
          rule: compiled?.text ?? proof.atom.span,
          fact: proof.fact?.span,
          path: proof.path,
        })),
      ) +
      "<h3>Why</h3>" +
      (requirements.length
        ? '<ul class="proofs" aria-label="Registry demographic requirements">' +
          requirements
            .map(({ value, reason }) => '<li class="proof" data-value="' + value + '"><p>' + esc(reason) + "</p></li>")
            .join("") +
          "</ul>"
        : "") +
      '<ul class="proofs">' +
      evidence
        .map(
          ({ value, proof, compiled, decisive }) =>
            '<li class="proof" data-value="' +
            value +
            (decisive ? '" data-decisive><p class="caption">Decisive exclusion</p>' : '">') +
            "<p><code>" +
            proofSpan(compiled?.text ?? proof.atom.span, proof.atom.span) +
            "</code></p><p>" +
            esc(this.clinicianView ? proof.reason : plainProof(proof)) +
            "</p>" +
            (proof.fact ? "<p><code>" + esc(proof.fact.span) + "</code></p>" : "") +
            (proof.path?.length && proof.fact
              ? proofGraph(note, proof.fact.span, proof.path, compiled?.text ?? proof.atom.span, decisive)
              : "") +
            "</li>",
        )
        .join("") +
      "</ul>" +
      relateQuery(evidence.filter(({ proof }) => proof.path?.length).length) +
      '<div id="route-results" aria-live="polite"></div>';
    $("summary").innerHTML = this.summary(trial, verdict, evidence);
    this.drawNav();
    this.markSelected();
    this.drawRehearsal();
    if (focus) {
      this.opened = true;
      selectTab($("tab-summary"));
      this.setStep("trial");
      $("proof-title").focus({ preventScroll: true });
    }
    if (verdict.state !== "eligible") {
      const startRoute = () => this.send({ type: "routes", trial: id });
      const unresolved = verdict.rules.filter(({ value }) => value === "unknown").length;
      if (unresolved < 4) startRoute();
      else {
        const route = document.createElement("button");
        route.type = "button";
        route.textContent = "Find a verified route";
        route.addEventListener("click", () => {
          route.disabled = true;
          route.textContent = "Checking possible routes…";
          startRoute();
        });
        $("route-results").append(route);
      }
    }
  }

  /** The trials of the open verdict list, beside the trial detail, so the next one is one click away. */
  private drawNav() {
    const state = $("results").querySelector<HTMLElement>("[data-verdict][aria-selected=true]")?.dataset.verdict;
    const titles = this.trialTitles();
    const rows = (this.result?.ranking ?? []).filter((row) => !state || state === "all" || row.state === state);
    const shown = rows.slice(0, 60);
    if (this.selected && !shown.some(({ trial }) => trial === this.selected)) {
      const open = rows.find(({ trial }) => trial === this.selected);
      if (open) shown.unshift(open);
    }
    $("trial-nav").innerHTML =
      '<p class="eyebrow">' +
      rows.length +
      " trials" +
      (state && state !== "all" ? " · " + esc(badges[state as keyof typeof badges].slice(2)) : "") +
      "</p><ul>" +
      shown
        .map(
          ({ trial, state: verdict }) =>
            '<li><button type="button" data-nav-trial="' +
            esc(trial) +
            '"' +
            (trial === this.selected ? ' aria-current="true"' : "") +
            '><span class="dot" data-state="' +
            (verdict ?? "") +
            '" aria-label="' +
            esc(verdict ? badges[verdict].slice(2) : "") +
            '"></span><code>' +
            esc(trial) +
            "</code><span>" +
            esc(clip(titles.get(trial) ?? trial, 70)) +
            "</span></button></li>",
        )
        .join("") +
      "</ul>";
  }

  /** The verdict first, in one sentence, then the facts that would settle it, each one click from a rehearsal. */
  private summary(
    trial: DemoSeed["trials"][number],
    verdict: ReturnType<Engine["match"]>["verdicts"][number],
    evidence: {
      value: string;
      proof: { atom: { concept?: string | null; span: string } };
      compiled?: { text: string; kind: string };
      decisive: boolean;
    }[],
  ): string {
    const names = new Map(this.seed?.concepts.map(([id, name]) => [id, name]));
    const demographic = verdict.demographics?.find(({ value }) => value === "false");
    const decisive = evidence.find(({ decisive }) => decisive);
    const open = evidence.filter(({ value }) => value === "unknown");
    const sentence =
      verdict.state === "ruled_out"
        ? demographic
          ? demographic.reason
          : "Excluded by a rule the note meets: " + (decisive?.compiled?.text ?? decisive?.proof.atom.span ?? "") + "."
        : verdict.state === "needs_checking"
          ? "Nothing rules the patient out, but the note does not settle " +
            open.length +
            " of this trial\u2019s " +
            evidence.length +
            " rules. It becomes Eligible only when every one is answered, so one answer rarely moves the verdict; watch the open count fall instead."
          : "Every rule the note can be checked against is satisfied.";
    const seen = new Set<string>();
    const ways = (verdict.state === "ruled_out" ? evidence.filter(({ decisive }) => decisive) : open)
      .filter(({ proof }) => {
        const concept = proof.atom.concept;
        if (!concept || seen.has(concept)) return false;
        seen.add(concept);
        return true;
      })
      .slice(0, 4);
    const facts = [
      ["Condition", trial.conditionsText],
      ["Age", ageRange(trial)],
      ["Sex", trial.sex],
      ["Phase", trial.phase],
      [this.seed?.snapshotDate ? "Status in 2021" : "Status", trial.status],
    ].filter((pair): pair is [string, string] => Boolean(pair[1]));
    return (
      '<div class="summary-trial"><p class="eyebrow">' +
      esc(trial.id) +
      '</p><dl class="facts-list">' +
      facts.map(([key, value]) => "<dt>" + key + "</dt><dd>" + esc(clip(value, 120)) + "</dd>").join("") +
      '</dl></div><div class="summary-verdict" data-state="' +
      verdict.state +
      '"><p class="eyebrow">Verdict</p><p class="verdict-word">' +
      esc(badges[verdict.state].slice(2)) +
      '</p><p class="verdict-reason">' +
      esc(sentence) +
      "</p>" +
      (ways.length
        ? '<div class="ways"><p class="eyebrow">' +
          (verdict.state === "ruled_out"
            ? "What if the note said otherwise? Try it and watch the verdict move"
            : "To settle it, ask about") +
          "</p><ul>" +
          ways
            .map(({ proof, compiled }) => {
              const concept = proof.atom.concept ?? "";
              const name = names.get(concept) ?? concept;
              return (
                "<li><div><strong>" +
                esc(name) +
                '</strong><p class="caption">' +
                esc(clip(compiled?.text ?? proof.atom.span, 110)) +
                '</p></div><div class="try">' +
                (verdict.state === "ruled_out"
                  ? ""
                  : '<button type="button" data-try-concept="' +
                    esc(concept) +
                    '" data-try-mode="has" aria-label="Try: patient has ' +
                    esc(name) +
                    '">Has it</button>') +
                '<button type="button" data-try-concept="' +
                esc(concept) +
                '" data-try-mode="denies" aria-label="Try: patient does not have ' +
                esc(name) +
                '">Does not</button></div></li>'
              );
            })
            .join("") +
          '</ul><p class="caption">Trying an answer rechecks every trial and puts the note back. Nothing is saved.</p></div>'
        : "") +
      (verdict.state === "needs_checking" && ways.length
        ? '<button type="button" class="primary try-all" data-try-all="' +
          esc(
            JSON.stringify([
              ...new Map(
                open.flatMap(({ proof, compiled }) =>
                  proof.atom.concept
                    ? [[proof.atom.concept, compiled?.kind === "exc" ? "denies" : "has"] as const]
                    : [],
                ),
              ).entries(),
            ]),
          ) +
          '">Try the answers that would let this patient in</button>'
        : "") +
      '<div class="actions"><button type="button" data-goto="tab-why">See the proof</button><button type="button" data-goto="tab-rehearse">Rehearse</button></div></div>'
    );
  }

  private renderRoutes(trial: string, routes: Route[]) {
    const container = $("route-results");
    if (!container) return;
    const oneFact = routes.some(({ steps }) => steps.length === 1 && steps[0].kind !== "wait");
    const cards = [...$("ranked").querySelectorAll<HTMLButtonElement>("[data-trial]")].filter(
      (button) => button.dataset.trial === trial,
    );
    if (oneFact)
      for (const card of cards) {
        if (card.querySelector("[data-one-fact]")) continue;
        const distance = document.createElement("span");
        distance.className = "caption";
        distance.dataset.oneFact = "true";
        distance.textContent = "One fact away";
        card.append(distance);
      }
    container.innerHTML = routes.length
      ? "<h3>What would change it</h3>" +
        (oneFact ? "<p>One fact away. The graph verified the change below.</p>" : "") +
        routes
          .map(({ steps, opens }) => {
            const nodes = steps
              .map((_, i) => '<circle class="route-stop" cx="' + (20 + i * 38) + '" cy="20" r="6"/>')
              .join("");
            const end = 20 + steps.length * 38;
            const graphic =
              '<svg class="svg-route" aria-hidden="true" viewBox="0 0 ' +
              (end + 20) +
              ' 40"><path class="route-line" pathLength="1" d="M20 20H' +
              end +
              '"/>' +
              nodes +
              '<circle class="route-open" cx="' +
              end +
              '" cy="20" r="6"/></svg>';
            return (
              graphic +
              "<ol>" +
              steps
                .map(
                  ({ text, until }) =>
                    "<li>" +
                    esc(text) +
                    (until
                      ? ' <button type="button" data-until="' + esc(until) + '">Add calendar reminder</button>'
                      : "") +
                    "</li>",
                )
                .join("") +
              "</ol><p>Verified hypothetical route to <code>" +
              opens.map(esc).join(", ") +
              "</code></p>"
            );
          })
          .join("")
      : '<p class="mute">No route was verified with the available evidence.</p>';
    for (const button of container.querySelectorAll<HTMLButtonElement>("[data-until]"))
      button.addEventListener("click", () => {
        if (button.dataset.until) downloadCalendar(button.dataset.until);
      });
  }

  private renderClaims(checks: ClaimCheck[]) {
    const tags = {
      verified: ["✓ Verified", ""],
      contradicted: ["✕ Contradicted", "ruled_out"],
      unverifiable: ["? Unverifiable", "needs_checking"],
    };
    $("claim-results").innerHTML = checks.length
      ? '<ul class="claim-list">' +
        checks
          .map(({ claim, result, rule, proof, demographic }) => {
            const [label, style] = tags[result];
            return (
              '<li class="claim-row"><span class="pill ' +
              style +
              '">' +
              label +
              "</span><p>" +
              esc(claim.text) +
              "</p>" +
              (rule ? "<code>" + esc(rule) + "</code>" : "") +
              (demographic ? "<p>" + esc(demographic.reason) + "</p>" : "") +
              (proof ? "<p>" + esc(proof.reason) + "</p>" : "") +
              "</li>"
            );
          })
          .join("") +
        "</ul>"
      : "<p>No supported claim was found in the answer.</p>";
  }

  private runTeam() {
    const trial = $<HTMLSelectElement>("trial-select").value;
    if (trial) this.send({ type: "team", trial });
  }

  private renderTeam({
    before,
    comparison,
    narrowedMatches,
    costs,
    clinic,
    peers,
    sameCondition,
  }: ReturnType<Engine["team"]>) {
    const names = new Map(this.seed?.concepts.map(([id, name]) => [id, name]));
    const columns = (["eligible", "needs_checking", "ruled_out"] as const)
      .map((state) => {
        const cards = clinic.filter((entry) => entry.state === state);
        return (
          '<section class="clinic-column"><h3>' +
          badge(state) +
          " <code>" +
          cards.length +
          "</code></h3>" +
          (cards.length
            ? "<ul>" +
              cards
                .map(
                  ({ label, decisive, narrowedState, demographic }) =>
                    "<li>" +
                    esc(label.replace(/^Synthetic case · /, "")) +
                    (decisive ? "<p><code>" + esc(decisive) + "</code></p>" : "") +
                    (demographic ? "<p>" + esc(demographic.reason) + "</p>" : "") +
                    (narrowedState ? "<p>Under the narrower rule " + badge(narrowedState) + "</p>" : "") +
                    "</li>",
                )
                .join("") +
              "</ul>"
            : '<p class="caption">No cases in this column.</p>') +
          "</section>"
        );
      })
      .join("");
    const results = $("team-results");
    const summary =
      "<p>Eligible in the synthetic cohort <code>" +
      before +
      "</code> of <code>" +
      clinic.length +
      "</code> synthetic patients</p>" +
      (comparison !== undefined
        ? '<p id="what-if">Eligible with the temporary narrowed rule <code>' +
          comparison +
          "</code></p><p>The narrowed exclusion matches <code>" +
          narrowedMatches +
          "</code></p>"
        : "");
    const idle = costs.filter(({ cost, matched }) => !cost && !matched).length;
    const rules =
      "<h2>Costliest exclusion rules</h2>" +
      '<p class="caption">Rules are sorted by how many patients they cost. <strong>Sole</strong> counts patients this rule alone keeps out. <strong>Matched</strong> counts every patient who triggers it. Pick a narrower concept under <strong>What if</strong> to see how many more patients would qualify; Relate rolls the change back.</p>' +
      (costs.length
        ? '<table class="exclusion-table"><thead><tr><th scope="col">Rule</th><th scope="col" data-number aria-label="Sole blocker">Sole</th>' +
          '<th scope="col" data-number aria-label="Matched exclusion">Matched</th>' +
          '<th scope="col">What if</th></tr></thead><tbody>' +
          [...costs]
            .sort((a, b) => b.cost - a.cost || b.matched - a.matched)
            .map(
              ({ id, text, cost, matched, narrower }) =>
                "<tr" +
                (cost || matched ? "" : ' class="idle" hidden') +
                "><td><code>" +
                esc(text) +
                "</code></td><td data-number>" +
                cost +
                "</td><td data-number>" +
                matched +
                "</td><td>" +
                (narrower.length > 1
                  ? '<select aria-label="Narrow exclusion ' +
                    esc(id) +
                    '" data-rule-options="' +
                    esc(id) +
                    '"><option value="">Narrow…</option>' +
                    narrower
                      .map(
                        (concept) =>
                          '<option value="' + esc(concept) + '">' + esc(names.get(concept) ?? concept) + "</option>",
                      )
                      .join("") +
                    "</select>"
                  : narrower.length === 1
                    ? '<button type="button" data-rule="' +
                      esc(id) +
                      '" data-child="' +
                      esc(narrower[0]) +
                      '">Trial with ' +
                      esc(names.get(narrower[0]) ?? narrower[0]) +
                      "</button>"
                    : '<span class="caption">No narrower concept</span>') +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table>" +
          (idle
            ? '<button type="button" class="link" data-show-idle>Show ' +
              idle +
              (idle === 1 ? " rule that keeps" : " rules that keep") +
              " no patient in this cohort out</button>"
            : "")
        : "<p>No exclusion rules in this record.</p>");
    const board =
      "<h2>Clinic board</h2><p>Screening outcomes for this synthetic cohort.</p>" +
      '<div class="clinic-board">' +
      columns +
      "</div>";
    const peerList =
      "<h2>Peers by condition and drug class</h2>" +
      (peers.length
        ? "<ul>" +
          peers
            .map(
              ({ id, title, shared, sharedClasses, onlySelected, onlyPeer }) =>
                '<li class="peer-row">' +
                esc(title) +
                " <code>" +
                esc(id) +
                "</code><p>" +
                shared +
                " shared atoms · " +
                onlySelected +
                " only in this trial · " +
                onlyPeer +
                ' only in the peer</p><p class="caption">' +
                sharedClasses.map((id) => esc(names.get(id) ?? id)).join(" · ") +
                '</p><button type="button" data-peer="' +
                esc(id) +
                '">View peer trial</button></li>',
            )
            .join("") +
          "</ul>"
        : "<p>No peers share both a study condition and an intervention class in this demo.</p>") +
      (sameCondition.length
        ? "<h2>Trials studying the same condition</h2><ul>" +
          sameCondition.map(({ id, title }) => "<li>" + esc(title) + " <code>" + esc(id) + "</code></li>").join("") +
          "</ul>"
        : "");
    results.innerHTML = summary + '<div id="team-tabs"></div>';
    renderTabs($("team-tabs"), "team", [
      ["Costly rules", rules],
      ["Clinic board", board],
      ["Peers", peerList],
    ]);
    for (const button of $("team-results").querySelectorAll<HTMLButtonElement>("[data-rule]"))
      button.addEventListener("click", () =>
        this.send({
          type: "team",
          trial: $<HTMLSelectElement>("trial-select").value,
          rule: button.dataset.rule,
          narrower: button.dataset.child,
        }),
      );
    for (const button of $("team-results").querySelectorAll<HTMLButtonElement>("[data-show-idle]"))
      button.addEventListener("click", () => {
        for (const row of $("team-results").querySelectorAll<HTMLElement>("tr.idle")) row.hidden = false;
        button.remove();
      });
    for (const button of $("team-results").querySelectorAll<HTMLButtonElement>("[data-peer]"))
      button.addEventListener("click", () => {
        const peer = button.dataset.peer;
        if (!peer) return;
        $<HTMLSelectElement>("trial-select").value = peer;
        this.runTeam();
      });
    for (const select of $("team-results").querySelectorAll<HTMLSelectElement>("[data-rule-options]"))
      select.addEventListener("change", () => {
        if (!select.value) return;
        this.send({
          type: "team",
          trial: $<HTMLSelectElement>("trial-select").value,
          rule: select.dataset.ruleOptions,
          narrower: select.value,
        });
      });
  }
}

customElements.define("ariadne-app", AriadneApp);
