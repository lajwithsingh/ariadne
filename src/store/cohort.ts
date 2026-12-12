/** Count exclusion costs and verify narrowing against temporary patient graphs. */
import { expressionAtoms } from "../core/compiler/deterministic.js";
import type { CompiledRule, DemographicEvidence, PatientGraph, Verdict } from "../core/contracts.js";
import { registryDemographics, withRegistryDemographics } from "../core/demographics.js";
import type { QueryConnection } from "./connection.js";
import { loadPatient, type TrialRow } from "./load.js";
import { prepareRegistryTrials } from "./queries.js";

/** Compute exclusion cost and evaluate one strictly narrower positive atom inside rolled-back transactions. */
export function scoreTrialCohort(
  conn: QueryConnection,
  db: { begin(): void; rollback(): void },
  trial: TrialRow,
  rules: readonly CompiledRule[],
  cohort: readonly (() => PatientGraph)[],
  broader: readonly { from: string; to: string }[],
  proposal?: { rule: string; child: string },
) {
  const evaluate = (set: CompiledRule[]) => prepareRegistryTrials(conn, [trial.id], new Map([[trial.id, set]]));
  const base = evaluate([...rules]);
  const costs = rules
    .filter(({ kind }) => kind === "exc")
    .map((rule) => {
      const [{ atom, negated }] = [...expressionAtoms(rule.root)];
      const canNarrow = rule.root.op === "ATOM" && !negated && atom.concept;
      return {
        id: rule.id,
        text: rule.text,
        cost: 0,
        matched: 0,
        narrower: canNarrow ? broader.filter(({ to }) => to === atom.concept).map(({ from }) => from) : [],
      };
    });
  let changed: ReturnType<typeof evaluate> | undefined;
  if (proposal) {
    const selected = costs.find(({ id }) => id === proposal.rule);
    if (!selected?.narrower.includes(proposal.child))
      throw new Error("Choose a direct MeSH child of a single positive exclusion atom");
    changed = evaluate(
      rules.map((rule) =>
        rule.id === selected.id && rule.root.op === "ATOM"
          ? { ...rule, root: { op: "ATOM", atom: { ...rule.root.atom, concept: proposal.child } } }
          : rule,
      ),
    );
  }
  const inclusions = new Set(rules.filter(({ kind }) => kind === "inc").map(({ id }) => id));
  const byRule = new Map(costs.map((row) => [row.id, row]));
  let before = 0;
  let after = 0;
  let narrowedMatches = 0;
  const outcomes: {
    state: Verdict["state"];
    narrowedState?: Verdict["state"];
    decisive?: string;
    demographic?: DemographicEvidence;
  }[] = [];
  for (const read of cohort) {
    db.begin();
    try {
      const patient = read();
      const checks = registryDemographics(patient, trial);
      const conflict = checks.find(({ value }) => value === "false");
      if (conflict) {
        outcomes.push({ state: "ruled_out", demographic: conflict, ...(changed && { narrowedState: "ruled_out" }) });
        continue;
      }
      loadPatient(conn, patient);
      const verdict = withRegistryDemographics(base(patient.id)()[0], checks);
      if (verdict.state === "eligible") before++;
      const unresolved = verdict.rules.filter(({ rule, value }) => {
        const entry = byRule.get(rule);
        if (entry && value === "true") entry.matched++;
        return value !== (inclusions.has(rule) ? "true" : "false");
      });
      const demographic = checks.find(({ value }) => value === "unknown");
      if (!demographic && rules.length > 1 && unresolved.length === 1 && unresolved[0].value === "true") {
        const cost = byRule.get(unresolved[0].rule);
        if (cost) cost.cost++;
      }
      const decisive = verdict.rules.find(({ rule, value }) => value === "true" && byRule.has(rule))?.rule;
      const outcome: (typeof outcomes)[number] = { state: verdict.state, decisive, demographic };
      if (changed) {
        const narrowerVerdict = withRegistryDemographics(changed(patient.id)()[0], checks);
        outcome.narrowedState = narrowerVerdict.state;
        if (narrowerVerdict.state === "eligible") after++;
        if (narrowerVerdict.rules.some(({ rule, value }) => rule === proposal?.rule && value === "true"))
          narrowedMatches++;
      }
      outcomes.push(outcome);
    } finally {
      db.rollback();
    }
  }
  return {
    before,
    costs: costs.sort((a, b) => b.cost - a.cost || b.matched - a.matched || a.id.localeCompare(b.id)),
    comparison: changed ? after : undefined,
    narrowedMatches: changed ? narrowedMatches : undefined,
    outcomes,
  };
}
