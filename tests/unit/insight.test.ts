import { describe, expect, it } from "vitest";
import {
  answerQuestion,
  blockers,
  changes,
  missing,
  openFacts,
  suggestedQuestions,
  type RuleView,
  type VerdictView,
} from "../../src/web/insight.js";

const rules = new Map<string, RuleView>([
  ["a#1", { text: "Heart disease", kind: "exc" }],
  ["a#2", { text: "Breast cancer", kind: "inc" }],
  ["b#1", { text: "Heart disease", kind: "exc" }],
]);
const titles = new Map([
  ["a", "Exercise trial"],
  ["b", "Diet trial"],
  ["c", "Walking trial"],
]);
const verdicts: VerdictView[] = [
  {
    trial: "a",
    state: "ruled_out",
    rules: [
      { rule: "a#1", value: "true" },
      { rule: "a#2", value: "true" },
    ],
  },
  { trial: "b", state: "ruled_out", rules: [{ rule: "b#1", value: "true" }] },
  {
    trial: "c",
    state: "needs_checking",
    rules: [{ rule: "a#2", value: "unknown" }],
    demographics: [{ value: "unknown", reason: "The registry limits age." }],
  },
];

describe("blockers and missing", () => {
  it("lists matched exclusions and failed inclusions only", () => {
    expect(blockers(verdicts[0], rules)).toEqual(["Heart disease"]);
    expect(blockers({ trial: "x", state: "ruled_out", rules: [{ rule: "a#2", value: "false" }] }, rules)).toEqual([
      "Breast cancer",
    ]);
  });
  it("adds registry limits that were broken or left open", () => {
    const registry: VerdictView = {
      trial: "x",
      state: "ruled_out",
      rules: [],
      demographics: [{ value: "false", reason: "Minimum age 80." }],
    };
    expect(blockers(registry, rules)).toEqual(["Minimum age 80."]);
    expect(missing(verdicts[2], rules)).toEqual(["Breast cancer", "The registry limits age."]);
  });
  it("skips rules it has no wording for", () => {
    expect(blockers({ trial: "x", state: "ruled_out", rules: [{ rule: "?", value: "true" }] }, rules)).toEqual([]);
    expect(missing({ trial: "x", state: "needs_checking", rules: [{ rule: "?", value: "unknown" }] }, rules)).toEqual(
      [],
    );
  });
});

describe("changes", () => {
  it("reports only the trials whose state moved", () => {
    const after: VerdictView[] = [{ ...verdicts[0], state: "needs_checking" }, verdicts[1], verdicts[2]];
    expect(changes(verdicts, after)).toEqual({
      changed: [{ trial: "a", from: "ruled_out", to: "needs_checking" }],
      unchanged: 2,
    });
  });
  it("ignores a trial that was not evaluated before", () => {
    expect(changes([], verdicts)).toEqual({ changed: [], unchanged: 3 });
  });
});

describe("answerQuestion", () => {
  const ask = (question: string, from = verdicts) => answerQuestion(question, from, rules, titles);
  it("explains each ruled-out trial with its blocker", () => {
    expect(ask(suggestedQuestions[0])).toEqual({
      heading: "Ruled out of 2 trials",
      items: ["Exercise trial: Heart disease", "Diet trial: Heart disease"],
    });
  });
  it("says so when nothing is ruled out", () => {
    expect(ask("Why not?", [verdicts[2]]).heading).toBe("No trial is ruled out for this patient");
  });
  it("lists what the note leaves open", () => {
    expect(ask(suggestedQuestions[1])).toEqual({
      heading: "1 trial need more information",
      items: ["Walking trial: Breast cancer; The registry limits age."],
    });
    expect(ask("What is missing?", [verdicts[0]]).heading).toBe("No trial needs more information");
  });
  it("lists satisfied trials, or the closest ones when there are none", () => {
    expect(ask(suggestedQuestions[2])).toEqual({
      heading: "No trial is fully satisfied yet",
      items: ["Walking trial could open if the note answers: Breast cancer; The registry limits age."],
    });
    expect(ask("Which trials could she join?", [{ trial: "a", state: "eligible", rules: [] }])).toEqual({
      heading: "1 trial the note already satisfies",
      items: ["Exercise trial"],
    });
  });
  it("names the rule behind the most exclusions", () => {
    expect(ask(suggestedQuestions[3])).toEqual({
      heading: "The rules that rule out the most trials",
      items: ["Heart disease — 2 trials"],
    });
    expect(ask("What is the biggest blocker?", [verdicts[2]]).heading).toBe("No trial is ruled out for this patient");
  });
  it("offers the suggested questions for anything else", () => {
    expect(ask("Tell me a joke")).toEqual({
      heading: "Ask Ariadne uses no AI, so it answers only these questions",
      items: [...suggestedQuestions],
    });
  });
});

describe("openFacts", () => {
  const rule = (concept: string | null, value: "true" | "false" | "unknown") => ({
    value,
    proof: { atom: { concept } },
  });
  it("counts each open concept once per trial that still needs checking, most common first", () => {
    const names = new Map([
      ["P", "Pregnancy"],
      ["S", "Stroke"],
    ]);
    const found = openFacts(
      [
        { state: "needs_checking", rules: [rule("P", "unknown"), rule("P", "unknown"), rule("S", "unknown")] },
        { state: "needs_checking", rules: [rule("P", "unknown"), rule(null, "unknown"), rule("S", "false")] },
        { state: "ruled_out", rules: [rule("S", "unknown")] },
      ],
      names,
    );
    expect(found).toEqual([
      { name: "Pregnancy", trials: 2 },
      { name: "Stroke", trials: 1 },
    ]);
    expect(openFacts([], names)).toEqual([]);
  });
});
