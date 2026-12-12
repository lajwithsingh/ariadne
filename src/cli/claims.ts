/** Run the registered 2021 chatbot claim benchmark or its synthetic fixture mock. */
import { readFileSync } from "node:fs";
import { benchmarkUserInput, loadAgentStudy, withAriadneTools, type BenchmarkStudy } from "../bench/agent.js";
import { withBenchmarkModel, type BenchmarkModel } from "../bench/agent-provider.js";
import { prepareModelBenchmark } from "../bench/agent-registration.js";
import { measureClaimAnswers, type ClaimBenchmarkCase } from "../bench/claims.js";
import type { DemoSeed } from "../web/engine.js";

const { mode, prompt, pairs, modelOptions, writeResult } = prepareModelBenchmark("claims");
const fixtureTrial = "NCT00000001";
const mockCases = [
  ["missed-exclusion", "contradicted", "The patient is eligible for " + fixtureTrial + "."],
  ["correct-exclusion", "verified", "The patient is not eligible for " + fixtureTrial + "."],
  ["invented-trial", "unverifiable", "The patient is eligible for NCT99999999."],
  ["invented-fact", "contradicted", "The patient has diabetes."],
] as const;

if (mode !== "dry") {
  const run = async (model?: BenchmarkModel, approved?: BenchmarkStudy) => {
    let seed: DemoSeed;
    let cases: ClaimBenchmarkCase[];
    if (model) {
      const study = approved ?? (await loadAgentStudy(pairs));
      seed = study.seed;
      cases = pairs.map(({ topic, trial }) => {
        const note = study.notes.get(topic);
        if (!note) throw new Error("A registered claim benchmark note is missing");
        return { id: topic, trial, note };
      });
    } else {
      seed = JSON.parse(readFileSync("web/data/demo.json", "utf8")) as DemoSeed;
      cases = mockCases.map(([id, expected]) => ({ id, trial: fixtureTrial, note: seed.cases[0].text, expected }));
    }
    return withAriadneTools(seed, (client) =>
      measureClaimAnswers(
        cases,
        async (row) => {
          if (!model) {
            const mock = mockCases.find(([id]) => id === row.id);
            if (!mock) throw new Error("No mock answer is registered for the fixture");
            return { content: mock[2], inputTokens: 0, outputTokens: 0 };
          }
          const rules = seed.rules.filter(({ trial }) => trial === row.trial);
          return model(
            [
              { role: "system", content: prompt },
              { role: "user", content: benchmarkUserInput("claims", row.trial, row.note, rules) },
            ],
            false,
            false,
          );
        },
        async ({ note }, answer) => {
          if (!answer.trim()) return { checks: [] };
          const checked = await client.callTool({ name: "check_claims", arguments: { note, answer } });
          if (checked.isError) throw new Error("The local graph could not check a benchmark answer");
          return checked.structuredContent;
        },
      ),
    );
  };
  const result = mode === "mock" ? await run() : await withBenchmarkModel(modelOptions, run);
  writeResult(result);
}
