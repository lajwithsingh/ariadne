/** Run the registered 2021 paired agent benchmark or its synthetic fixture mock. */
import { readFileSync } from "node:fs";
import {
  evaluateAgent,
  loadAgentStudy,
  withAriadneTools,
  type AgentPair,
  type BenchmarkStudy,
} from "../bench/agent.js";
import { withBenchmarkModel, type BenchmarkModel } from "../bench/agent-provider.js";
import { prepareModelBenchmark } from "../bench/agent-registration.js";
import type { DemoSeed } from "../web/engine.js";

const mock: AgentPair = { topic: "fixture", trial: "NCT00000001", expected: "excluded" };
const { mode, prompt, pairs, repeats, modelOptions, writeResult } = prepareModelBenchmark("agent", [mock]);

const mockModel: BenchmarkModel = (messages, allowTool) => {
  const explanation = messages.find(({ role }) => role === "tool");
  const excluded = explanation && /"state":"ruled_out"/.test(explanation.content);
  return Promise.resolve({
    content: JSON.stringify({
      decision: excluded ? "excluded" : "eligible",
      ruleIds: excluded ? [mock.trial + "#2"] : [],
    }),
    toolCalls: allowTool ? [{ function: { name: "explain_trial", arguments: {} } }] : [],
    inputTokens: 0,
    outputTokens: 0,
  });
};

if (mode !== "dry") {
  const run = async (model: BenchmarkModel, approved?: BenchmarkStudy) => {
    let study = approved;
    if (mode === "mock") {
      const seed = JSON.parse(readFileSync("web/data/demo.json", "utf8")) as DemoSeed;
      study = { seed, notes: new Map([[mock.topic, seed.cases[0].text]]) };
    }
    const { seed, notes } = study ?? (await loadAgentStudy(pairs));
    return withAriadneTools(seed, (client) =>
      evaluateAgent({
        pairs,
        notes,
        seed,
        prompt,
        repeats,
        model,
        explain: async (note, trial) => {
          const response = await client.callTool({ name: "explain_trial", arguments: { note, trial } });
          if (response.isError) throw new Error("The local graph could not explain a registered trial");
          return response.structuredContent;
        },
      }),
    );
  };
  const result = mode === "mock" ? await run(mockModel) : await withBenchmarkModel(modelOptions, run);
  writeResult(result);
}
