/** Match independent parser labels one-to-one by canonical field and anchored text. */
import type { Atom, Duration } from "../core/contracts.js";
import { matchScores, maximumMatches } from "../core/metrics.js";
import { normalizeRuleUnit } from "../core/units.js";

type Leaf = Pick<Atom, "span" | "concept" | "value" | "window">;
type Field = "concept" | "value" | "window";
type Observation = { text: string; expected: readonly Leaf[]; predicted: readonly Leaf[] };

function mark(duration: Duration | undefined) {
  return duration ? [duration.n, duration.unit] : null;
}

function canonical(leaf: Leaf, field: Field): string | undefined {
  if (field === "concept") return leaf.concept;
  if (field === "window") return leaf.window && JSON.stringify([mark(leaf.window.within), mark(leaf.window.since)]);
  const value = leaf.value;
  return (
    value && JSON.stringify([value.cmp, value.v, value.v2 ?? null, normalizeRuleUnit(value.unit) ?? value.unit.trim()])
  );
}

function positions(text: string, span: string): number[] {
  if (!span.length) return [];
  const offsets = [];
  for (let index = text.indexOf(span); index >= 0; index = text.indexOf(span, index + 1)) offsets.push(index);
  return offsets;
}

function fieldCounts(observations: readonly Observation[], field: Field, exact: boolean) {
  const counts = { correct: 0, predicted: 0, expected: 0 };
  for (const { text, expected, predicted } of observations) {
    const project = (leaves: readonly Leaf[]) =>
      leaves.flatMap((leaf) => {
        const key = canonical(leaf, field);
        return key === undefined ? [] : [{ key, span: leaf.span, offsets: positions(text, leaf.span) }];
      });
    const actual = project(predicted);
    const truth = project(expected);
    counts.predicted += actual.length;
    counts.expected += truth.length;
    counts.correct += maximumMatches(
      actual.map((a) =>
        truth.flatMap((b, index) => {
          if (a.key !== b.key) return [];
          const matches = exact
            ? a.span === b.span
            : a.offsets.some((i) => b.offsets.some((j) => i < j + b.span.length && j < i + a.span.length));
          return matches ? [index] : [];
        }),
      ),
    );
  }
  return counts;
}

/** Score strict spans and intersecting spans, reporting counts only for sparse window labels. */
export function parseFieldScores(observations: readonly Observation[]) {
  const summarize = (field: "concept" | "value", exact: boolean) => {
    const c = fieldCounts(observations, field, exact);
    return { ...c, ...matchScores(c.correct, c.predicted, c.expected) };
  };
  return {
    concept: { strict: summarize("concept", true), overlap: summarize("concept", false) },
    value: { strict: summarize("value", true), overlap: summarize("value", false) },
    window: { strict: fieldCounts(observations, "window", true), overlap: fieldCounts(observations, "window", false) },
  };
}

/** Pool exact span matches across concept, value and window fields for the pilot's primary score. */
export function pilotStrictF1(scores: ReturnType<typeof parseFieldScores>): number {
  const fields = [scores.concept.strict, scores.value.strict, scores.window.strict];
  const total = (field: "correct" | "predicted" | "expected") => fields.reduce((sum, counts) => sum + counts[field], 0);
  return matchScores(total("correct"), total("predicted"), total("expected")).f1;
}
