/** Generate the paired 2021 compiler report and optional Chia development scores. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { createDeterministicCompiler } from "../core/compiler/deterministic.js";
import { schemaVersion, type CompiledRule } from "../core/contracts.js";
import { buildMeshGraph } from "../core/mesh.js";
import { scoreChiaArchive } from "./chia.js";
import { isChiaDevelopment, verifyChiaSplit } from "./chia-split.js";
import { dataDir, loadDataset, loadMeshDescriptors } from "./data.js";
import { WEIGHTS } from "./freeze.js";
import { compilationKey, compilerProtocol, runModelCompilation } from "./model-compile.js";
import { restrictModelCohort } from "./model-cohort.js";
import { scoreCompilerCohort } from "./nist.js";
import { compilerModel } from "./openrouter.js";

type ModelRun = Awaited<ReturnType<typeof runModelCompilation>>;
type Options = {
  root: string;
  provider: string;
  prompt: string;
  mode: "dry" | "live" | "cached";
  concurrency?: number;
};

const cohortApproval = z.object({
  status: z.literal("complete"),
  compilerProtocol: z.literal(compilerProtocol),
  provider: z.string(),
  identity: z.object({ model: z.literal(compilerModel), promptHash: z.string() }),
  strictMicroF1: z.object({ deterministic: z.number().min(0).max(1), modelWithFallback: z.number().min(0).max(1) }),
});

function validatorSummary(run: ModelRun, count: number) {
  const reasons = new Map<string, number>();
  for (const { rejection } of run.outcomes.values())
    if (rejection) reasons.set(rejection, (reasons.get(rejection) ?? 0) + 1);
  const fallbacks = [...reasons.values()].reduce((sum, next) => sum + next, 0);
  const accepted = run.outcomes.size - fallbacks;
  return {
    completed: run.outcomes.size,
    criteria: count,
    accepted,
    fallbacks,
    fallbackRate: run.outcomes.size ? fallbacks / run.outcomes.size : null,
    reasons: Object.fromEntries(reasons),
  };
}

async function freezeCohortPrompt(options: Options, approvedHash: string | undefined) {
  if (!approvedHash) throw new Error("Pass --prompt-hash from the reviewed, completed pilot");
  const hash = createHash("sha256").update(options.prompt).digest("hex");
  if (hash !== approvedHash) throw new Error("The approved pilot hash differs from the current prompt");
  const committed = execFileSync("git", ["show", "HEAD:prompts/compile.v1.md"], {
    cwd: options.root,
    encoding: "utf8",
  });
  if (createHash("sha256").update(committed.replace(/\r\n?/g, "\n")).digest("hex") !== hash)
    throw new Error("Commit the pilot-reviewed prompt before starting the cohort");
  const path = join(dataDir(), "compiler-cohort-2021-prompt.json");
  const freeze =
    JSON.stringify({ promptHash: hash, provider: options.provider, model: compilerModel, compilerProtocol }) + "\n";
  if (options.mode === "live") {
    const pilot = cohortApproval.parse(
      JSON.parse(await readFile(join(options.root, "results/compiler-pilot-2021.json"), "utf8")),
    );
    if (pilot.provider !== options.provider || pilot.identity.promptHash !== hash)
      throw new Error("The completed pilot uses a different prompt or provider");
    if (pilot.strictMicroF1.modelWithFallback <= pilot.strictMicroF1.deterministic)
      throw new Error("The completed pilot must beat v1 on strict pooled F1 before starting the cohort");
    try {
      await writeFile(path, freeze, { flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  if ((await readFile(path, "utf8")) !== freeze)
    throw new Error("The cohort is already frozen to another prompt or provider");
}

/** Compile or score only the preregistered candidates of the 2021 comparison. */
export async function runCompilerCohort(options: Options, approvedHash: string | undefined): Promise<void> {
  if (options.mode !== "dry") await freezeCohortPrompt(options, approvedHash);
  const cohort = restrictModelCohort(await loadDataset("2021", dataDir(), undefined, { judgedOnly: true }));
  const ds = cohort.dataset;
  const compile = createDeterministicCompiler(ds.mesh);
  const rules = [...ds.trials.values()].flatMap(compile);
  const run = await runModelCompilation({
    ...options,
    scope: "cohort",
    rules,
    mesh: ds.mesh,
    dir: dataDir(),
    known: new Set(ds.descriptors.map(({ ui }) => ui)),
    environment: process.env,
  });
  const { outcomes, ...metadata } = run;
  const validator = validatorSummary(run, rules.length);
  const summary = {
    schemaVersion,
    split: 2021,
    pool: cohort.registration,
    trials: ds.trials.size,
    ...metadata,
    validator,
  };
  if (options.mode === "dry") {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  if (outcomes.size !== rules.length || options.mode === "live") {
    const complete = outcomes.size === rules.length;
    console.log(JSON.stringify({ ...summary, complete }, null, 2));
    if (!complete) process.exitCode = 1;
    return;
  }
  const catalog = new Map<string, CompiledRule[]>([...ds.trials.keys()].map((id) => [id, []]));
  for (const { rule } of outcomes.values()) catalog.get(rule.trial)?.push(rule);
  const weights = z.object({ study: z.number().nonnegative() }).parse(JSON.parse(await readFile(WEIGHTS, "utf8")));
  const scores = scoreCompilerCohort(ds, cohort.bm25, catalog, weights);
  const report = { ...summary, weights, ...scores };
  const results = join(options.root, "results");
  await mkdir(results, { recursive: true });
  await writeFile(join(results, "compiler-v2-2021.json"), JSON.stringify(report, null, 2) + "\n");
  const table = [
    "# NIST 2021 paired compiler comparison",
    "",
    `Each arm re-ranks the same top ${cohort.registration.depth} BM25 candidates per registered topic. The main 2021 benchmark uses the full judged pools.`,
    "",
    "| Arm | NDCG@10 | Excluded@10 |",
    "| --- | ---: | ---: |",
    ...[scores.v1, scores.v2].map(
      ({ name, mean }) => `| ${name} | ${mean.ndcg10.toFixed(6)} | ${mean.excluded10.toFixed(6)} |`,
    ),
    "",
    "| Paired comparison | p-value | Wins | Losses | Ties |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...Object.entries(scores.comparisons).map(
      ([metric, { p, wins, losses, ties }]) => `| ${metric} | ${p.toFixed(6)} | ${wins} | ${losses} | ${ties} |`,
    ),
    "",
    `The validator used deterministic fallback for ${validator.fallbacks} of ${validator.criteria} criteria.`,
    `OpenRouter reported ${metadata.usage?.inputTokens} input tokens and ${metadata.usage?.outputTokens} output tokens, including ${metadata.usage?.reasoningTokens} reasoning tokens. Billed spend was $${metadata.usage?.usd.toFixed(6)}.`,
    "",
  ].join("\n");
  await writeFile(join(results, "compiler-v2-2021.md"), table);
  console.log("Wrote results/compiler-v2-2021.json and .md");
}

/** Compile and grade model rules only on the trial-level Chia development split. */
export async function runChiaModel(options: Options): Promise<void> {
  const descriptors = loadMeshDescriptors();
  const mesh = buildMeshGraph(descriptors);
  const path = join(dataDir(), "chia/chia_without_scope.zip");
  const registration = verifyChiaSplit(path);
  const train = (id: string) => isChiaDevelopment(registration.seed, id);
  const rules: CompiledRule[] = [];
  const compile = createDeterministicCompiler(mesh);
  const deterministic = scoreChiaArchive(
    path,
    mesh,
    (trial) => {
      const compiled = compile(trial);
      rules.push(...compiled);
      return compiled;
    },
    train,
  );
  const run = await runModelCompilation({
    ...options,
    rules,
    mesh,
    known: new Set(descriptors.map(({ ui }) => ui)),
    scope: "chia",
    dir: dataDir(),
    environment: process.env,
  });
  const { outcomes, ...metadata } = run;
  const validator = validatorSummary(run, rules.length);
  if (options.mode === "dry" || outcomes.size !== rules.length) {
    console.log(JSON.stringify({ ...metadata, validator }, null, 2));
    if (options.mode !== "dry") process.exitCode = 1;
    return;
  }
  const model = scoreChiaArchive(
    path,
    mesh,
    (trial) =>
      compile(trial).map((rule) => {
        const outcome = outcomes.get(compilationKey(rule));
        if (!outcome) throw new Error("The model Chia cache is incomplete");
        return outcome.rule;
      }),
    train,
  );
  const results = join(options.root, "results");
  await mkdir(results, { recursive: true });
  await writeFile(
    join(results, "chia-v2-development.json"),
    JSON.stringify(
      {
        schemaVersion,
        split: "development",
        seed: registration.seed,
        cohortHash: registration.development.sha256,
        ...metadata,
        validator,
        deterministic,
        model,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Wrote results/chia-v2-development.json");
}
