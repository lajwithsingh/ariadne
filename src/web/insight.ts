/**
 * Plain answers about one set of verdicts. Everything here reads the verdicts and rules already on
 * screen, so a question gets the same answer as the proof beside it and no model is involved.
 */

type State = "eligible" | "needs_checking" | "ruled_out";

/** The part of a verdict the questions need. */
export interface VerdictView {
  trial: string;
  state: State;
  rules: readonly { rule: string; value: "true" | "false" | "unknown" }[];
  demographics?: readonly { value: "true" | "false" | "unknown"; reason: string }[];
}

/** The wording and direction of one compiled rule. */
export interface RuleView {
  text: string;
  kind: "inc" | "exc";
}

/** What a question returns: a heading and one line per trial or rule. */
export interface Answer {
  heading: string;
  items: string[];
}

/** Questions the Ask panel offers; each one has a real answer for any set of verdicts. */
export const suggestedQuestions = [
  "Which trials is this patient ruled out of, and why?",
  "Which trials need more information?",
  "Which trials could this patient join?",
  "Which rule rules out the most trials?",
] as const;

const lines = (count: number, noun: string) => count + " " + noun + (count === 1 ? "" : "s");

/** Why a trial rules the patient out: each exclusion that matched, each inclusion that failed, then the registry limits. */
export function blockers(verdict: VerdictView, rules: ReadonlyMap<string, RuleView>): string[] {
  const fromRules = verdict.rules.flatMap(({ rule, value }) => {
    const compiled = rules.get(rule);
    if (!compiled) return [];
    return (compiled.kind === "exc" && value === "true") || (compiled.kind === "inc" && value === "false")
      ? [compiled.text]
      : [];
  });
  const fromRegistry = (verdict.demographics ?? [])
    .filter(({ value }) => value === "false")
    .map(({ reason }) => reason);
  return [...fromRules, ...fromRegistry];
}

/** Which rules the note leaves open for a trial. */
export function missing(verdict: VerdictView, rules: ReadonlyMap<string, RuleView>): string[] {
  const fromRules = verdict.rules.flatMap(({ rule, value }) => {
    const text = rules.get(rule)?.text;
    return value === "unknown" && text ? [text] : [];
  });
  const fromRegistry = (verdict.demographics ?? [])
    .filter(({ value }) => value === "unknown")
    .map(({ reason }) => reason);
  return [...fromRules, ...fromRegistry];
}

/** The trials whose state differs between two evaluations of the same trial set. */
export function changes(
  before: readonly VerdictView[],
  after: readonly VerdictView[],
): { changed: { trial: string; from: State; to: State }[]; unchanged: number } {
  const was = new Map(before.map(({ trial, state }) => [trial, state]));
  const changed = after.flatMap(({ trial, state }) => {
    const from = was.get(trial);
    return from && from !== state ? [{ trial, from, to: state }] : [];
  });
  return { changed, unchanged: after.length - changed.length };
}

/** Answer one typed or suggested question from the verdicts on screen. */
export function answerQuestion(
  question: string,
  verdicts: readonly VerdictView[],
  rules: ReadonlyMap<string, RuleView>,
  titles: ReadonlyMap<string, string>,
): Answer {
  const title = (trial: string) => titles.get(trial) ?? trial;
  const withState = (state: State) => verdicts.filter((verdict) => verdict.state === state);
  const asked = question.toLowerCase();
  if (/\b(most|biggest|top|common|often)\b/.test(asked)) {
    const counts = new Map<string, number>();
    for (const verdict of withState("ruled_out"))
      for (const reason of new Set(blockers(verdict, rules))) counts.set(reason, (counts.get(reason) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return top.length
      ? {
          heading: "The rules that rule out the most trials",
          items: top.map(([reason, n]) => reason + " — " + lines(n, "trial")),
        }
      : { heading: "No trial is ruled out for this patient", items: [] };
  }
  if (/ruled out|exclu|why not|can'?t|cannot|not eligible|blocked/.test(asked)) {
    const out = withState("ruled_out");
    return {
      heading: out.length ? "Ruled out of " + lines(out.length, "trial") : "No trial is ruled out for this patient",
      items: out.map((verdict) => title(verdict.trial) + ": " + blockers(verdict, rules).join("; ")),
    };
  }
  if (/check|missing|unknown|more info|unclear|need to know/.test(asked)) {
    const open = withState("needs_checking");
    return {
      heading: open.length ? lines(open.length, "trial") + " need more information" : "No trial needs more information",
      items: open.map((verdict) => title(verdict.trial) + ": " + missing(verdict, rules).slice(0, 2).join("; ")),
    };
  }
  if (/could|can (she|he|they|the patient)|join|eligible|qualif|match/.test(asked)) {
    const clear = withState("eligible");
    if (clear.length)
      return {
        heading: lines(clear.length, "trial") + " the note already satisfies",
        items: clear.map(({ trial }) => title(trial)),
      };
    return {
      heading: "No trial is fully satisfied yet",
      items: withState("needs_checking")
        .slice(0, 3)
        .map(
          (verdict) =>
            title(verdict.trial) + " could open if the note answers: " + missing(verdict, rules).slice(0, 2).join("; "),
        ),
    };
  }
  return {
    heading: "Ask Ariadne uses no AI, so it answers only these questions",
    items: [...suggestedQuestions],
  };
}

/** The part of a verdict that says which concept each rule asked about. */
export interface OpenFactView {
  state: State;
  rules: readonly { value: "true" | "false" | "unknown"; proof: { atom: { concept?: string | null } } }[];
}

/** The facts missing from the note that stay open in the most trials, so the next question to ask is clear. */
export function openFacts(
  verdicts: readonly OpenFactView[],
  names: ReadonlyMap<string, string>,
  limit = 5,
): { name: string; trials: number }[] {
  const counts = new Map<string, number>();
  for (const verdict of verdicts) {
    if (verdict.state !== "needs_checking") continue;
    const open = new Set(
      verdict.rules.flatMap(({ value, proof }) =>
        value === "unknown" && proof.atom.concept ? [proof.atom.concept] : [],
      ),
    );
    for (const concept of open) counts.set(concept, (counts.get(concept) ?? 0) + 1);
  }
  return [...counts]
    .map(([concept, trials]) => ({ name: names.get(concept) ?? concept, trials }))
    .sort((a, b) => b.trials - a.trials || a.name.localeCompare(b.name))
    .slice(0, limit);
}
