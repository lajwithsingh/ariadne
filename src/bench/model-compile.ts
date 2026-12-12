/** Compile public registry criteria offline with validation, caching and budget reservations. */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { MeshGraph } from "../core/mesh.js";
import { compiledRuleSchema, type CompiledRule } from "../core/contracts.js";
import { abbreviationTerms } from "../core/patient.js";
import { expressionAtoms } from "../core/compiler/deterministic.js";
import { findMeasurement } from "../core/compiler/patterns.js";
import { modelFallback, validateModelRule } from "../core/compiler/validator.js";
import { readCompileCache, writeCompileCache } from "./compile-cache.js";
import { CompilerBudgetExceeded, openCompilerBudget, readCompilerUsage } from "./compiler-budget.js";
import { compilerModel, openRouterClient, outputTokenLimit, type CompilerModelClient } from "./openrouter.js";

const schema = z.toJSONSchema(compiledRuleSchema);
/** Version the model inputs and validation rules independently of the prompt text. */
export const compilerProtocol = 2;

/** A key that also distinguishes inclusion and exclusion records in Chia. */
export const compilationKey = ({ id, kind }: CompiledRule): string => `${id}:${kind}`;

function modelInput(
  rule: CompiledRule,
  mesh: MeshGraph,
  known: ReadonlySet<string>,
  abbreviations: ReturnType<typeof abbreviationTerms>,
) {
  const hints = new Map<string, Set<string>>();
  const add = (span: string, ids: string[]) => {
    const values = hints.get(span) ?? new Set<string>();
    for (const id of ids) if (known.has(id)) values.add(id);
    if (values.size) hints.set(span, values);
  };
  for (const { start, end, ids } of mesh.dict.match(rule.text)) add(rule.text.slice(start, end), ids);
  for (const { re, ui } of abbreviations) for (const match of rule.text.matchAll(re)) add(match[0], [ui]);
  for (const { atom } of expressionAtoms(rule.root)) {
    for (const { start, end, ids } of mesh.dict.match(atom.span)) add(atom.span.slice(start, end), ids);
    const measurement = findMeasurement(atom.span);
    if (measurement?.concept) add(measurement.mention, [measurement.concept]);
  }
  const offered = new Set([...hints.values()].flatMap((ids) => [...ids]));
  return {
    input: JSON.stringify({
      rule: { id: rule.id, trial: rule.trial, kind: rule.kind, text: rule.text },
      candidates: [...hints].map(([span, ids]) => ({ span, concepts: [...ids] })),
    }),
    offered,
  };
}

/** Select the cache identity and process a fixed set of source criteria in bounded batches. */
export async function runModelCompilation(options: {
  rules: readonly CompiledRule[];
  mesh: MeshGraph;
  known: ReadonlySet<string>;
  prompt: string;
  provider: string;
  dir: string;
  scope: "pilot" | "cohort" | "chia";
  mode: "dry" | "live" | "cached";
  environment: NodeJS.ProcessEnv;
  concurrency?: number;
}) {
  const { rules, mesh, known, provider, dir, scope, mode, environment } = options;
  const concurrency = z
    .number()
    .int()
    .min(1)
    .max(32)
    .parse(options.concurrency ?? 4);
  if (!/^[a-z0-9][a-z0-9/-]*$/i.test(provider) || provider.endsWith("/"))
    throw new Error("Use --provider with an exact OpenRouter endpoint tag");
  const prompt = options.prompt.replace(/\r\n?/g, "\n");
  const promptHash = createHash("sha256").update(prompt).digest("hex");
  const identity = { model: compilerModel, promptHash };
  const providerDir = provider.replaceAll("/", "_");
  const cacheDir = join(
    dir,
    "compile-cache",
    `openrouter-v${compilerProtocol}`,
    providerDir,
    scope === "pilot" ? "pilot" : "shared",
  );
  const rejectionDir = join(dir, "compiler-pilot-rejections", providerDir, promptHash);
  const run = JSON.stringify([scope, provider, compilerModel, promptHash, compilerProtocol]);
  const abbreviations = abbreviationTerms(new Map(mesh.concepts.map(({ name, ui }) => [name, ui])));
  const distinct = new Map(rules.map((rule) => [rule.text, rule]));
  const outcomes = new Map<string, { rule: CompiledRule; rejection?: string }>();
  let requests = 0;
  let estimate = 0;
  const systemBytes = Buffer.byteLength(prompt + JSON.stringify(schema));
  const cap = Number(environment.ARIADNE_MAX_USD ?? "");
  if (mode === "live" && (!Number.isFinite(cap) || cap <= 0))
    throw new Error("Set ARIADNE_MAX_USD to a positive finite project budget for a live run");
  const budget = mode === "live" ? await openCompilerBudget(dir, cap, run) : undefined;
  const cachedUsage = mode === "cached" ? await readCompilerUsage(dir, run) : undefined;
  let client: ReturnType<typeof openRouterClient> | undefined;
  let budgetExhausted = false;
  const cached = (rule: CompiledRule, context: ReturnType<typeof modelInput>) =>
    readCompileCache(cacheDir, rule, identity, known, context.offered);
  const compile = async (rule: CompiledRule) => {
    const context = modelInput(rule, mesh, known, abbreviations);
    if (await cached(rule, context)) return;
    requests++;
    estimate += Math.ceil((systemBytes + Buffer.byteLength(context.input)) / 4);
    if (!budget || mode !== "live" || budgetExhausted) return;
    const { ARIADNE_LLM_BASE_URL: baseUrl, ARIADNE_LLM_API_KEY: key, ARIADNE_LLM_MODEL: model } = environment;
    if (!baseUrl || !key || !model)
      throw new Error("Set ARIADNE_LLM_BASE_URL, ARIADNE_LLM_API_KEY and ARIADNE_LLM_MODEL in the terminal");
    client ??= openRouterClient({ baseUrl, key, model, provider, schema });
    let candidate: Awaited<ReturnType<CompilerModelClient["request"]>>;
    try {
      candidate = await (await client).request(prompt, context.input, budget.reserve);
    } catch (error) {
      if (error instanceof CompilerBudgetExceeded) {
        budgetExhausted = true;
        return;
      }
      throw error;
    }
    const result =
      candidate.format === "json"
        ? validateModelRule(candidate.value, rule, known, context.offered)
        : modelFallback(rule, candidate.format);
    if (result.accepted) {
      result.rule.provenance = { ...identity, validator: "pass", date: new Date().toISOString().slice(0, 10) };
    } else if (scope === "pilot") {
      await mkdir(rejectionDir, { recursive: true });
      const name = createHash("sha256").update(compilationKey(rule)).digest("hex");
      await writeFile(
        join(rejectionDir, `${name}.json`),
        JSON.stringify(
          {
            identity,
            provider,
            rule: rule.id,
            criterion: rule.text,
            reason: result.reason,
            answer: candidate.raw,
          },
          null,
          2,
        ) + "\n",
        { mode: 0o600 },
      );
    }
    await writeCompileCache(cacheDir, result, identity);
  };
  try {
    const inputs = [...distinct.values()];
    for (let i = 0; i < inputs.length; i += concurrency) {
      const batch = await Promise.allSettled(inputs.slice(i, i + concurrency).map(compile));
      const failure = batch.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      if (budgetExhausted) break;
      if (mode === "live" && i !== 0 && i % 100 === 0) console.log(`Checked ${i} distinct criteria.`);
    }
    if (mode !== "dry") {
      for (const rule of rules) {
        const result = await cached(rule, modelInput(rule, mesh, known, abbreviations));
        if (result)
          outcomes.set(compilationKey(rule), {
            rule: result.rule,
            ...(!result.accepted && { rejection: result.reason }),
          });
      }
    }
    const planned =
      mode === "dry"
        ? await openRouterClient({
            baseUrl: environment.ARIADNE_LLM_BASE_URL ?? "https://openrouter.ai/api/v1",
            model: compilerModel,
            provider,
            schema,
          })
        : undefined;
    return {
      identity,
      compilerProtocol,
      provider,
      scope,
      concurrency,
      requests,
      distinct: distinct.size,
      estimatedInputTokens: estimate,
      maxOutputTokens: requests * outputTokenLimit,
      ...(planned && planned.estimate(requests, estimate, concurrency)),
      outcomes,
      budgetExhausted,
      usage: budget?.summary() ?? cachedUsage,
    };
  } finally {
    await budget?.close();
  }
}
