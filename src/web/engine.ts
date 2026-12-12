/** Evaluate browser demo cases, temporary route proposals and trial-team comparisons. */
import { BM25 } from "../core/bm25.js";
import { checkClaims } from "../core/claims.js";
import { patientGraphSchema, type PatientGraph, type Verdict } from "../core/contracts.js";
import { registryDemographics, withRegistryDemographics } from "../core/demographics.js";
import { readPatientGraph, SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { trialPeers } from "../core/peers.js";
import { rank, type Weights } from "../core/rank.js";
import { routesToTrials } from "../core/route.js";
import { PhraseDict } from "../core/text.js";
import type { QueryConnection } from "../store/connection.js";
import { scoreTrialCohort } from "../store/cohort.js";
import { loadPatient } from "../store/load.js";
import { loadRegistry, type RegistryDiff, type RegistryRows } from "../store/registry.js";
import { prepareStoredTrials, studyRelevance } from "../store/queries.js";

/** Generated registry seed for the local demo. */
export interface DemoSeed extends RegistryRows {
  source: string;
  snapshotDate?: string;
  teamTrial?: string;
  auraDiff?: RegistryDiff;
  weights: Weights;
  dict: [string, string][];
  cases: {
    id: string;
    text: string;
    label?: string;
    focusTrial?: string;
    pool: string[];
    keyword: Record<string, number>;
  }[];
  teamCases?: { label?: string; text: string }[];
}

/** Build a local demo over the same query surface in Node and WASM. */
export function createDemoEngine(
  seed: DemoSeed,
  conn: QueryConnection,
  db: { begin(): void; commit(): void; rollback(): void },
) {
  const concepts = seed.concepts.map(([ui, name, trees]) => ({ ui, name, trees }));
  const broader = seed.broader.map(([from, to]) => ({ from, to }));
  const dict = new PhraseDict();
  for (const [phrase, concept] of seed.dict) dict.add(phrase, concept);
  const mesh = { concepts, dict, broader, drugClasses: seed.drugClasses };
  const trials = new Map(seed.trials.map((trial) => [trial.id, trial]));
  const kinds = new Map(seed.rules.map(({ id, kind }) => [id, kind]));
  const exclusions = new Set(seed.rules.filter(({ kind }) => kind === "exc").map(({ id }) => id));
  const pool = [...trials.keys()];
  const bm25 = new BM25();
  for (const t of seed.trials) bm25.add(t.id, [t.title, t.conditionsText, t.summary, t.eligibilityText].join("\n"));
  bm25.finish();
  loadRegistry(conn, db, seed);
  const transaction = <T>(run: () => T): T => {
    db.begin();
    try {
      return run();
    } finally {
      db.rollback();
    }
  };
  const withDemographics = (record: PatientGraph, verdict: Verdict) => {
    const metadata = trials.get(verdict.trial);
    if (!metadata) throw new Error("Registry trial metadata is missing");
    return withRegistryDemographics(verdict, registryDemographics(record, metadata));
  };
  const prepare = prepareStoredTrials(conn, pool);
  let patient: PatientGraph | undefined;
  let verdicts: Verdict[] = [];

  function match(text: string, refDate: string, ids = pool, scores?: Record<string, number>, asOf = refDate) {
    const evaluate = ids === pool ? prepare : prepareStoredTrials(conn, ids);
    const result = transaction(() => {
      const note = readPatientGraph("current", text, refDate, mesh);
      // Relative dates belong to the note. Rechecking the trial moves the evaluation clock only.
      const record = asOf === refDate ? note : patientGraphSchema.parse({ ...note, refDate: asOf });
      loadPatient(conn, record);
      const evaluated = evaluate(record.id).map((verdict) => withDemographics(record, verdict));
      const summary = new Map(
        evaluated.map(({ trial, state, rules, demographics }) => [
          trial,
          { state, unknowns: [...rules, ...(demographics ?? [])].filter(({ value }) => value === "unknown").length },
        ]),
      );
      const ranking = rank(ids, scores ? new Map(Object.entries(scores)) : bm25.score(text, ids), {
        verdicts: summary,
        study: studyRelevance(conn, record.id, ids),
        studyWeight: seed.weights.study,
      });
      return { patient: record, verdicts: evaluated, ranking };
    });
    patient = result.patient;
    verdicts = result.verdicts;
    return result;
  }

  function team(
    trial: string,
    ruleId?: string,
    narrower?: string,
    cohort: readonly { label?: string; text: string }[] = seed.teamCases ?? seed.cases,
  ) {
    const metadata = trials.get(trial);
    if (!metadata) throw new Error("Unrecognized trial");
    const selected = seed.rules.filter((rule) => rule.trial === trial);
    const counts = scoreTrialCohort(
      conn,
      db,
      metadata,
      selected,
      cohort.map((sample) => () => readPatientGraph("cohort", sample.text, SNAPSHOT_REFERENCE_DATE, mesh)),
      broader,
      ruleId && narrower ? { rule: ruleId, child: narrower } : undefined,
    );
    const peers = trialPeers(metadata, seed.trials, broader, seed.rules).sort(
      (a, b) => b.shared - a.shared || a.id.localeCompare(b.id),
    );
    const sameCondition = seed.trials
      .filter(({ id, studies }) => id !== trial && studies.some((item) => metadata.studies.includes(item)))
      .map(({ id, title }) => ({ id, title }));
    const { outcomes, ...totals } = counts;
    const clinic = outcomes.map((outcome, i) => ({ ...outcome, label: cohort[i].label ?? "Case " + (i + 1) }));
    return { ...totals, clinic, peers, sameCondition };
  }

  return {
    match,
    clearPatient() {
      patient = undefined;
      verdicts = [];
    },
    routes(trial: string) {
      const selected = verdicts.find((v) => v.trial === trial);
      if (
        !patient ||
        !selected ||
        selected.state === "eligible" ||
        selected.demographics?.some(({ value }) => value !== "true")
      )
        return [];
      const evaluate = prepareStoredTrials(conn, [trial]);
      const verify = (proposed: PatientGraph) =>
        transaction(() => {
          loadPatient(conn, proposed);
          const verdict = evaluate(proposed.id, { routeEvidence: true })[0];
          if (!verdict) throw new Error("Missing route verification result");
          return withDemographics(proposed, verdict);
        });
      return routesToTrials(patient, [verify(patient)], (_, proposed) => verify(proposed), kinds);
    },
    claims(answer: string, note?: string, date = SNAPSHOT_REFERENCE_DATE) {
      const currentPatient = patient;
      const currentVerdicts = verdicts;
      try {
        if (note?.trim()) match(note, date);
        const record = patient;
        if (!record) return [];
        return transaction(() =>
          checkClaims(
            answer,
            record,
            new Map(verdicts.map((v) => [v.trial, v])),
            (text) => readPatientGraph("claim", text, record.refDate, mesh).facts,
            exclusions,
          ),
        );
      } finally {
        patient = currentPatient;
        verdicts = currentVerdicts;
      }
    },
    team,
  };
}
