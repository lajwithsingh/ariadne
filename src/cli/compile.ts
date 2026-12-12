/** Compile the development registry rules locally and report their provenance. */
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { readCompileCache } from "../bench/compile-cache.js";
import { runChiaModel, runCompilerCohort } from "../bench/compiler-comparison.js";
import { createCompilerDiagnostics } from "../bench/compiler-diagnostics.js";
import { dataDir, loadMeshDescriptors, loadQrels, loadTrials } from "../bench/data.js";
import { compilationKey, runModelCompilation } from "../bench/model-compile.js";
import { parseFieldScores, pilotStrictF1 } from "../bench/parser.js";
import { readLabelledTrials, readParserReference } from "../bench/parser-reference.js";
import { createDeterministicCompiler, expressionAtoms } from "../core/compiler/deterministic.js";
import type { CompiledRule } from "../core/contracts.js";
import { schemaVersion } from "../core/contracts.js";
import { buildMeshGraph } from "../core/mesh.js";

const root = resolve(import.meta.dirname, "../..");

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      "cached-model": { type: "string" },
      pilot: { type: "boolean" },
      cohort: { type: "boolean" },
      chia: { type: "boolean" },
      score: { type: "boolean" },
      "prompt-hash": { type: "string" },
      "dry-run": { type: "boolean" },
      provider: { type: "string" },
      concurrency: { type: "string" },
    },
  });
  const prompt =
    values.pilot || values.cohort || values.chia || values["cached-model"]
      ? (await readFile(join(root, "prompts/compile.v1.md"), "utf8")).replace(/\r\n?/g, "\n")
      : "";
  const scopes = [values.pilot, values.cohort, values.chia].filter(Boolean);
  if (values.concurrency !== undefined && !scopes.length) throw new Error("--concurrency requires a model scope");
  const concurrency = values.concurrency === undefined ? undefined : Number(values.concurrency);
  if (concurrency !== undefined && (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 32))
    throw new Error("--concurrency requires an integer between 1 and 32");
  if (scopes.length > 1 || (values.score && values["dry-run"]))
    throw new Error("Choose one model scope and one run mode");
  if (values["prompt-hash"] && !values.cohort) throw new Error("--prompt-hash requires --cohort");
  if (values.cohort || values.chia) {
    if (!values.provider || values["cached-model"])
      throw new Error("Model scopes require --provider and cannot use --cached-model");
    const mode = values["dry-run"] ? "dry" : values.score ? "cached" : "live";
    const options = { root, prompt, provider: values.provider, mode, concurrency } as const;
    if (values.cohort) await runCompilerCohort(options, values["prompt-hash"]);
    else await runChiaModel(options);
    return;
  }
  if (values.pilot) {
    if (!values.provider || values["cached-model"])
      throw new Error("--pilot requires --provider and cannot use --cached-model");
    const mode = values["dry-run"] ? "dry" : values.score ? "cached" : "live";
    await runPilot(prompt, values.provider, mode, concurrency);
    return;
  }
  if (values.provider || values["dry-run"] || values.score)
    throw new Error("Model flags require an explicit model scope");
  const identity = values["cached-model"]
    ? { model: values["cached-model"], promptHash: createHash("sha256").update(prompt).digest("hex") }
    : undefined;
  const descriptors = loadMeshDescriptors();
  const concepts = new Set(descriptors.map(({ ui }) => ui));
  const mesh = buildMeshGraph(descriptors);
  const compile = createDeterministicCompiler(mesh);
  const diagnostics = createCompilerDiagnostics(mesh.dict);
  const judged = new Set<string>();
  for (const pool of loadQrels("2021").values()) for (const id of pool.keys()) judged.add(id);
  const trials = await loadTrials(undefined, judged);

  const counts = { rules: 0, deterministic: 0, cachedModel: 0, validatorFallback: 0, cacheMiss: 0 };
  const cacheDir = join(dataDir(), "compile-cache");
  async function* records(): AsyncGenerator<string> {
    for (const trial of trials.values())
      for (const baseline of compile(trial)) {
        const cached = identity ? await readCompileCache(cacheDir, baseline, identity, concepts) : undefined;
        const rule = cached?.rule ?? baseline;
        diagnostics.observe(rule);
        counts.rules++;
        if (cached?.accepted) counts.cachedModel++;
        else counts.deterministic++;
        if (cached && !cached.accepted) counts.validatorFallback++;
        if (identity && !cached) counts.cacheMiss++;
        yield JSON.stringify(rule) + "\n";
      }
  }

  const out = process.env.ARIADNE_COMPILED_OUTPUT ?? join(dataDir(), "compiled-2021.jsonl");
  const temp = `${out}.${randomUUID()}.tmp`;
  try {
    await pipeline(Readable.from(records()), createWriteStream(temp, { flags: "wx" }));
    await rename(temp, out);
  } finally {
    await rm(temp, { force: true });
  }
  const report = {
    schemaVersion,
    split: 2021,
    ...(identity && { cacheIdentity: identity }),
    trials: trials.size,
    ...counts,
    unresolvedBySignal: diagnostics.report(),
  };
  await mkdir(join(root, "results"), { recursive: true });
  await writeFile(join(root, "results/compile-report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(
    `Compiled ${counts.rules} rules for ${trials.size} development trials. Wrote results/compile-report.json.`,
  );
}

async function runPilot(
  prompt: string,
  provider: string,
  mode: "dry" | "cached" | "live",
  concurrency: number | undefined,
): Promise<void> {
  const { labels, labelHash } = readParserReference(root);
  const trials = await readLabelledTrials(labels);
  const descriptors = loadMeshDescriptors();
  const mesh = buildMeshGraph(descriptors);
  const known = new Set(descriptors.map(({ ui }) => ui));
  const compile = createDeterministicCompiler(mesh);
  const rules = labels.map(({ trial, text }) => {
    // Match the first verbatim registry occurrence, as the deterministic reference scorer does.
    const criteria = trials.get(trial)?.criteria ?? [];
    const index = criteria.findIndex((criterion) => criterion.text === text);
    if (index < 0) throw new Error(`Missing labelled criterion in ${trial}`);
    const [rule] = compile({ id: trial, criteria: [criteria[index]] });
    return { ...rule, id: `${trial}#${index + 1}` };
  });
  const run = await runModelCompilation({
    rules,
    mesh,
    known,
    prompt,
    provider,
    dir: dataDir(),
    scope: "pilot",
    mode,
    concurrency,
    environment: process.env,
  });
  const { outcomes, ...metadata } = run;
  const criteria = rules.length;
  if (mode === "dry") {
    console.log(JSON.stringify({ ...metadata, criteria }, null, 2));
    return;
  }
  const leaves = (rule: CompiledRule) => [...expressionAtoms(rule.root)].map(({ atom }) => atom);
  const scores = labels.map(({ text, atoms }, index) => ({
    text,
    expected: atoms,
    predicted: leaves(rules[index]),
  }));
  const completed = rules.length === outcomes.size;
  if (!completed && mode === "cached") throw new Error("Complete the live pilot before replaying its cached scores");
  const cases = rules.map((rule, index) => {
    const result = outcomes.get(compilationKey(rule));
    return {
      rule: rule.id,
      text: rule.text,
      observed: result ? leaves(result.rule) : null,
      fallback: result?.rejection,
      expected: labels[index].atoms,
    };
  });
  const fallback = new Map<string, number>();
  for (const { rejection } of outcomes.values())
    if (rejection) fallback.set(rejection, (fallback.get(rejection) ?? 0) + 1);
  const accepted = [...outcomes.values()].filter(({ rule }) => rule.compiler === "model").length;
  const deterministic = parseFieldScores(scores);
  const modelWithFallback = completed
    ? parseFieldScores(scores.map((row, i) => ({ ...row, predicted: cases[i].observed ?? [] })))
    : null;
  const report = {
    schemaVersion,
    ...metadata,
    labelHash,
    criteria,
    labelProvenance: "AI-drafted reference labels, not clinician-reviewed",
    status: completed ? "complete" : "budget_reached",
    deterministic,
    modelWithFallback,
    strictMicroF1: {
      deterministic: pilotStrictF1(deterministic),
      modelWithFallback: modelWithFallback ? pilotStrictF1(modelWithFallback) : null,
    },
    validator: { accepted, completed: outcomes.size, fallbackReasons: Object.fromEntries(fallback) },
    cases,
  };
  await mkdir(join(root, "results"), { recursive: true });
  await writeFile(join(root, "results/compiler-pilot-2021.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`Prompt SHA-256 ${report.identity.promptHash}. Provider ${report.provider}.`);
  console.log(`Pilot ${report.status}. Wrote results/compiler-pilot-2021.json.`);
  if (!completed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Offline compilation failed");
  process.exitCode = 1;
});
