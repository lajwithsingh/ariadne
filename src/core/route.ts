/** Find hypothetical verification steps whose combined evidence opens a trial. */
import type { Atom, Fact, PatientGraph, Route, Step, Verdict } from "./contracts.js";
import { hasUnreadNumericLimit } from "./compiler/patterns.js";
import { compareRuleValue } from "./evaluator/evaluate.js";
import { dateFromEpochDay, shiftCalendarDate, utcEpochDay } from "./temporal.js";
import { normalizeRuleUnit } from "./units.js";

type Proposal = { patient: PatientGraph; steps: Step[] };
const dateText = (date: Date) => date.toISOString().slice(0, 10);
const day = (date: string) => utcEpochDay(date);

function nextDate(atom: Atom, fact: Fact, refDate: string): string | undefined {
  if (!atom.window || fact.certainty === "absent" || (fact.when?.at === undefined && fact.when?.agoDays === undefined))
    return;
  const event = dateFromEpochDay(fact.when.at ? day(fact.when.at) : day(refDate) - (fact.when.agoDays ?? 0));
  if (atom.window.since) {
    const until = dateText(shiftCalendarDate(event, atom.window.since, 1));
    if (until > refDate) return until;
  }
  if (atom.window.within) {
    const until = utcEpochDay(dateText(shiftCalendarDate(event, atom.window.within, 1))) + 1;
    if (until > day(refDate)) return dateText(dateFromEpochDay(until));
  }
}

function wait(proposal: Proposal, atom: Atom, until: string): Proposal {
  const delta = day(until) - day(proposal.patient.refDate);
  const facts = proposal.patient.facts.map((fact) =>
    fact.when?.agoDays === undefined ? fact : { ...fact, when: { ...fact.when, agoDays: fact.when.agoDays + delta } },
  );
  return {
    patient: { ...proposal.patient, refDate: until, facts },
    steps: [...proposal.steps, { kind: "wait", atom, until, text: `Recheck this time requirement on ${until}.` }],
  };
}

function measurementValues(limit: NonNullable<Atom["value"]>): number[] {
  const offset = Math.max(0.01, Math.abs(limit.v) * 0.01);
  const high = limit.v2 ?? limit.v;
  return [...new Set([limit.v - offset, limit.v, high, high + offset])].filter(Number.isFinite);
}

function verify(proposal: Proposal, atom: Atom): Proposal[] {
  if (
    !atom.concept ||
    atom.kind === "age" ||
    atom.kind === "sex" ||
    atom.unresolvedScope ||
    hasUnreadNumericLimit(atom)
  )
    return [];
  const existing = proposal.patient.facts.filter(({ concept }) => concept === atom.concept);
  if (
    existing.some(
      ({ certainty, value }) => certainty === "absent" || (certainty === "present" && (!atom.value || value)),
    )
  )
    return [];
  const { concept, value, window } = atom;
  if (proposal.steps.some(({ atom: prior }) => prior.concept === concept)) return [];
  if (value && !normalizeRuleUnit(value.unit)) return [];
  const ref = new Date(`${proposal.patient.refDate}T00:00:00.000Z`);
  const when = window && {
    at: window.since ? dateText(shiftCalendarDate(ref, window.since, -1)) : proposal.patient.refDate,
  };
  const documented: Fact = { concept, certainty: "present", span: atom.span, when };
  const facts: Fact[] = value
    ? measurementValues(value).map((v) => ({ ...documented, value: { v, unit: value.unit } }))
    : [documented, { ...documented, certainty: "absent", when: undefined }];
  return facts.map((fact) => {
    const step: Step = value
      ? {
          kind: "test",
          atom,
          text: `Confirm a documented measurement is ${compareRuleValue(fact.value?.v ?? Number.NaN, value.unit, value) === "true" ? "within" : "outside"} the limit in “${atom.span}”.`,
        }
      : {
          kind: "question",
          atom,
          text: `Confirm whether “${atom.span}” is ${fact.certainty === "absent" ? "absent" : "documented"}.`,
        };
    return {
      patient: { ...proposal.patient, facts: [...proposal.patient.facts, fact] },
      steps: [...proposal.steps, step],
    };
  });
}

function order(a: Proposal, b: Proposal): number {
  const nonwait = (plan: Proposal) => plan.steps.filter(({ kind }) => kind !== "wait").length;
  return (
    nonwait(a) - nonwait(b) || a.patient.refDate.localeCompare(b.patient.refDate) || a.steps.length - b.steps.length
  );
}

/** Verify and merge candidate routes using a caller-supplied rolled-back trial evaluation. */
export function routesToTrials(
  patient: PatientGraph,
  trials: readonly Verdict[],
  evaluate: (trial: string, proposed: PatientGraph) => Verdict,
  kinds: ReadonlyMap<string, "inc" | "exc">,
): Route[] {
  const groups = new Map<string, { plan: Proposal; opens: string[] }>();
  for (const trial of trials) {
    if (trial.state === "eligible" || trial.demographics?.some(({ value }) => value !== "true")) continue;
    const queue: { plan: Proposal; verdict: Verdict }[] = [{ plan: { patient, steps: [] }, verdict: trial }];
    const seen = new Set<string>();
    while (queue.length) {
      queue.sort((a, b) => order(a.plan, b.plan));
      const entry = queue.shift();
      if (!entry) break;
      const { plan, verdict } = entry;
      if (verdict.state === "eligible") {
        const key = JSON.stringify(plan.steps);
        const group = groups.get(key) ?? { plan, opens: [] };
        group.opens.push(trial.trial);
        groups.set(key, group);
        break;
      }
      if (plan.steps.length >= 7 || seen.size >= 128) continue;
      const blocked = verdict.rules.filter(
        ({ value, rule }) => value !== (kinds.get(rule) === "exc" ? "false" : "true"),
      );
      for (const proof of blocked.flatMap(({ proof, alternatives }) => alternatives ?? [proof])) {
        if (seen.size >= 128) break;
        const until = proof.fact && nextDate(proof.atom, proof.fact, plan.patient.refDate);
        const choices = until
          ? [wait(plan, proof.atom, until)]
          : proof.value === "unknown" &&
              (!proof.fact ||
                proof.fact.certainty === "possible" ||
                proof.fact.certainty === "family" ||
                (proof.atom.value && !proof.fact.value))
            ? verify(plan, proof.atom)
            : [];
        for (const proposed of choices) {
          if (seen.size >= 128) break;
          const key = JSON.stringify([proposed.patient.refDate, proposed.patient.facts]);
          if (seen.has(key)) continue;
          seen.add(key);
          queue.push({ plan: proposed, verdict: evaluate(trial.trial, proposed.patient) });
        }
      }
    }
  }
  return [...groups.values()]
    .sort((a, b) => order(a.plan, b.plan))
    .slice(0, 7)
    .map(({ plan, opens }) => ({ steps: plan.steps, opens }));
}
