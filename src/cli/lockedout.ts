/** Measure known and unresolved eligibility across the 2021 snapshot's demo condition. */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import registry from "../../config/demo-registry-2021.json" with { type: "json" };
import { extraRuleConcepts, loadMeshDescriptors, loadTopics, streamSnapshotTrials } from "../bench/data.js";
import { createDeterministicCompiler } from "../core/compiler/deterministic.js";
import type { CompiledRule, Verdict } from "../core/contracts.js";
import { buildMeshGraph } from "../core/mesh.js";
import { readPatientGraph, SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { registryDemographics, withRegistryDemographics } from "../core/demographics.js";
import { parseAge, parseEligibilityTextblock, splitCriteria } from "../core/trials.js";
import { applySchema, loadConcepts, loadPatient, loadTrials, trialMetadata, type TrialRow } from "../store/load.js";
import { openNodeConnection } from "../store/node.js";
import { prepareRegistryTrials } from "../store/queries.js";

const caveat =
  "This diagnostic covers one condition in the historical 2021 registry and its matching development topics. The counts reflect the compiler, reader and evaluator. Compound or unresolved qualifications and missing patient facts can affect every verdict. These counts cannot establish a clinical exclusion rate. Ariadne explains trial rules. It is not medical advice.";
const descriptors = loadMeshDescriptors();
const mesh = buildMeshGraph(descriptors);
const known = new Set(mesh.concepts.map(({ ui }) => ui));
const headings = new Map(descriptors.map(({ name, ui }) => [name, ui]));
const names = new Map(descriptors.map(({ ui, name }) => [ui, name]));
const compile = createDeterministicCompiler(mesh);
const conn = openNodeConnection();

try {
  applySchema(conn, { fulltext: false });
  loadConcepts(conn, mesh);
  const scope = new Set(
    conn
      .query("MATCH (c:Concept)-[:BROADER*0..]->(:Concept {id:$id}) RETURN DISTINCT c.id AS id", {
        id: registry.studyCondition,
      })
      .rows.map(({ id }) => String(id)),
  );
  if (!scope.size) throw new Error("The registered study condition is absent from MeSH");
  let scanned = 0;
  const rows = new Map<string, TrialRow>();
  const catalog = new Map<string, CompiledRule[]>();
  for await (const raw of streamSnapshotTrials()) {
    scanned++;
    const sex = raw.sex.toLowerCase();
    const row = trialMetadata(
      {
        ...raw,
        sex: sex === "female" || sex === "male" ? sex : "all",
        minAge: parseAge(raw.minAge),
        maxAge: parseAge(raw.maxAge),
        summary: "",
        officialTitle: "",
        eligibilityText: raw.eligibility,
        interventions: [],
      },
      mesh.dict,
      headings,
      known,
    );
    if (!row.studies.some((id) => scope.has(id))) continue;
    if (rows.has(raw.id)) throw new Error("The scoped snapshot includes a duplicate trial ID");
    const eligibilityText = parseEligibilityTextblock(raw.eligibility);
    rows.set(raw.id, { ...row, eligibilityText: eligibilityText.slice(0, 8000) });
    catalog.set(raw.id, compile({ id: raw.id, criteria: splitCriteria(eligibilityText) }));
  }
  if (!rows.size) throw new Error("The scoped registry contains no trials");
  const trialIds = [...rows.keys()].sort();
  const rules = trialIds.flatMap((id) => catalog.get(id) ?? []);
  const fingerprint = createHash("sha256");
  for (const id of trialIds) fingerprint.update(JSON.stringify([rows.get(id), catalog.get(id)]) + "\n");
  loadConcepts(conn, { concepts: extraRuleConcepts(descriptors, known, rules), broader: [], drugClasses: [] });
  loadTrials(conn, [...rows.values()]);
  const exclusions = new Map(rules.filter(({ kind }) => kind === "exc").map((rule) => [rule.id, rule.text]));
  const candidates = prepareRegistryTrials(conn, trialIds, catalog);
  const counts: Record<Verdict["state"], number> = { eligible: 0, ruled_out: 0, needs_checking: 0 };
  const byConcept = new Map<string, number>();
  const examples = new Map<string, { id: string; criterion: string; atom: string; concept: string | undefined }>();
  const topics = loadTopics("2021");
  let included = 0;
  console.log(`Compiled ${rows.size} historical registry trials for the registered condition.`);
  for (const { id, text } of topics) {
    conn.begin();
    try {
      const patient = readPatientGraph(id, text, SNAPSHOT_REFERENCE_DATE, mesh);
      if (
        !patient.facts.some(
          ({ concept, certainty }) => scope.has(concept) && (certainty === "present" || certainty === "past"),
        )
      )
        continue;
      included++;
      loadPatient(conn, patient);
      for (const verdict of candidates(patient.id)()) {
        const trial = rows.get(verdict.trial);
        if (!trial) throw new Error("Evaluation returned a trial outside the registered condition");
        counts[withRegistryDemographics(verdict, registryDemographics(patient, trial)).state]++;
        const concepts = new Set<string>();
        for (const { rule, value, proof } of verdict.rules) {
          const criterion = exclusions.get(rule);
          if (value !== "true" || !criterion) continue;
          const { concept, span } = proof.atom;
          if (concept) concepts.add(concept);
          if (!examples.has(rule)) examples.set(rule, { id: rule, criterion, atom: span, concept });
        }
        for (const concept of concepts) byConcept.set(concept, (byConcept.get(concept) ?? 0) + 1);
      }
    } finally {
      conn.rollback();
    }
  }
  const spotCheck = [...examples.values()]
    .map((entry) => ({
      entry,
      order: createHash("sha256")
        .update("ariadne-locked-out-2021:" + entry.id)
        .digest("hex"),
    }))
    .sort((a, b) => a.order.localeCompare(b.order))
    .slice(0, 30)
    .map(({ entry }) => ({
      ...entry,
      heading: entry.concept ? names.get(entry.concept) : undefined,
    }));
  const exclusionsByConcept = [...byConcept]
    .map(([concept, pairs]) => ({ concept, heading: names.get(concept) ?? concept, pairs }))
    .sort((a, b) => b.pairs - a.pairs || a.concept.localeCompare(b.concept));
  const report = {
    split: 2021,
    condition: registry.studyCondition,
    heading: names.get(registry.studyCondition),
    referenceDate: SNAPSHOT_REFERENCE_DATE,
    snapshotTrialsScanned: scanned,
    conditionTrials: rows.size,
    topicsExamined: topics.length,
    topicsInScope: included,
    conditionPairs: included * rows.size,
    counts,
    exclusionsByConcept,
    spotCheck,
    compiledSnapshotHash: fingerprint.digest("hex"),
    caveat,
  };
  writeFileSync("results/lockedout-2021.json", JSON.stringify(report, null, 2) + "\n");
  console.log(`Wrote results/lockedout-2021.json from ${included} in-scope development notes.`);
} finally {
  conn.close();
}
