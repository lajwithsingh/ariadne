/** Score compiler leaves against independent 2021 reference labels. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { loadMeshDescriptors } from "../bench/data.js";
import { createDeterministicCompiler, expressionAtoms } from "../core/compiler/deterministic.js";
import { schemaVersion } from "../core/contracts.js";
import { buildMeshGraph } from "../core/mesh.js";
import { parseFieldScores } from "../bench/parser.js";
import { parserCriterionIdentity, readLabelledTrials, readParserReference } from "../bench/parser-reference.js";

const root = resolve(import.meta.dirname, "../..");
const { values } = parseArgs({ options: { diagnostics: { type: "boolean" } } });
if (!values.diagnostics) {
  const { labels, labelHash } = readParserReference(root);
  const trials = await readLabelledTrials(labels);
  const compile = createDeterministicCompiler(buildMeshGraph(loadMeshDescriptors()));
  let matchedCriteria = 0;
  const observations = labels.map(({ trial, text, atoms }) => {
    const record = trials.get(trial);
    const rule = record && compile(record).find((candidate) => candidate.text === text);
    if (rule) matchedCriteria++;
    return { text, expected: atoms, predicted: rule ? [...expressionAtoms(rule.root)].map(({ atom }) => atom) : [] };
  });
  const scores = parseFieldScores(observations);
  mkdirSync(join(root, "results"), { recursive: true });
  writeFileSync(
    join(root, "results/parser-atoms-2021.json"),
    JSON.stringify(
      {
        schemaVersion,
        split: 2021,
        labelProvenance: "Independently AI-drafted reference labels",
        criteria: labels.length,
        matchedCriteria,
        labelHash,
        scores,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Wrote independent atom scores to results/parser-atoms-2021.json");
} else await scoreDiagnostics();

async function scoreDiagnostics() {
  const annotation = parserCriterionIdentity.extend({
    kind: z.enum(["inc", "exc"]),
    polarity: z.enum(["positive", "negative", "mixed"]),
  });
  const annotations = z
    .array(annotation)
    .length(50)
    .parse(JSON.parse(readFileSync(join(root, "tests/fixtures/parser-gold-2021.json"), "utf8")));
  const trials = await readLabelledTrials(annotations);
  const compile = createDeterministicCompiler(buildMeshGraph(loadMeshDescriptors()));
  const checks = annotations.map(({ trial: id, text, kind, polarity }) => {
    const trial = trials.get(id);
    const rule = trial && compile(trial).find((candidate) => candidate.text === text);
    const signs = rule && new Set([...expressionAtoms(rule.root)].map(({ negated }) => negated));
    const observed = signs && (signs.size > 1 ? "mixed" : signs.has(true) ? "negative" : "positive");
    return {
      trial: id,
      rule: rule?.id ?? null,
      kind: { expected: kind, observed: rule?.kind ?? null },
      polarity: { expected: polarity, observed: observed ?? null },
    };
  });

  const kindCorrect = checks.filter(({ kind }) => kind.expected === kind.observed).length;
  const polarityCorrect = checks.filter(({ polarity }) => polarity.expected === polarity.observed).length;
  const kindAccuracy = kindCorrect / checks.length;
  const polarityAccuracy = polarityCorrect / checks.length;
  const output = join(root, "results", "parser-2021.json");
  mkdirSync(join(root, "results"), { recursive: true });
  writeFileSync(
    output,
    JSON.stringify(
      {
        schemaVersion,
        split: 2021,
        labelProvenance: "agent-written labels",
        purpose: "development diagnostics only; kind is copied from the source section",
        trials: checks.length,
        kindCorrect,
        kindAccuracy,
        polarityCorrect,
        polarityAccuracy,
        alwaysPositiveBaseline: annotations.filter(({ polarity }) => polarity === "positive").length / checks.length,
        checks,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Kind ${kindCorrect}/${checks.length}; polarity ${polarityCorrect}/${checks.length}. Wrote ${output}`);
}
