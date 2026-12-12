/** Score patient assertions without retaining the evaluated notes or facts in the report. */
import type { MeshGraph } from "../core/mesh.js";
import { maximumMatches, matchScores } from "../core/metrics.js";
import { readPatientGraph } from "../core/patient.js";

/** Local gold labels for a topic, with MeSH IDs and an explicit reference date. */
export interface ReaderAnnotation {
  topic: string;
  refDate: string;
  asserted: string[];
}

function countHierarchyMatches(
  predicted: ReadonlySet<string>,
  expected: ReadonlySet<string>,
  neighbors: ReadonlyMap<string, ReadonlySet<string>>,
): number {
  const positions = new Map([...expected].map((id, index) => [id, index]));
  return maximumMatches(
    [...predicted].map((id) =>
      [id, ...(neighbors.get(id) ?? [])].flatMap((candidate) => {
        const position = positions.get(candidate);
        return position === undefined ? [] : [position];
      }),
    ),
  );
}

/** Compute aggregate asserted-concept precision and recall from local gold labels. */
export function scoreReaderNotes(
  topics: ReadonlyMap<string, string>,
  labels: readonly ReaderAnnotation[],
  mesh: Pick<MeshGraph, "dict" | "concepts" | "drugClasses" | "broader">,
) {
  const totals = { correct: 0, predicted: 0, expected: 0 };
  const neighbors = new Map<string, Set<string>>();
  for (const { from, to } of mesh.broader) {
    const children = neighbors.get(to) ?? new Set<string>();
    const parents = neighbors.get(from) ?? new Set<string>();
    children.add(from);
    parents.add(to);
    neighbors.set(to, children);
    neighbors.set(from, parents);
  }
  let lenientCorrect = 0;
  for (const label of labels) {
    const note = topics.get(label.topic);
    if (note === undefined) throw new Error("A labelled 2021 topic is unavailable");
    const patient = readPatientGraph(label.topic, note, label.refDate, mesh);
    const expected = new Set(label.asserted);
    const predicted = new Set(
      patient.facts
        .filter(({ certainty, value }) => !value && (certainty === "present" || certainty === "past"))
        .map(({ concept }) => concept),
    );
    totals.expected += expected.size;
    totals.predicted += predicted.size;
    for (const concept of predicted) if (expected.has(concept)) totals.correct++;
    lenientCorrect += countHierarchyMatches(predicted, expected, neighbors);
  }
  return {
    topics: labels.length,
    predicted: totals.predicted,
    expected: totals.expected,
    strict: { correct: totals.correct, ...matchScores(totals.correct, totals.predicted, totals.expected) },
    lenient: { correct: lenientCorrect, ...matchScores(lenientCorrect, totals.predicted, totals.expected) },
  };
}
