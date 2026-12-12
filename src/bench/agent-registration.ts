/** Register two separate 2021 benchmark protocols before making any model calls. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import registration from "../../config/agent-2021.json" with { type: "json" };
import { sampleAgentPairs, type AgentPair } from "./agent.js";
import { benchmarkCost, resolveBenchmarkEndpoint } from "./agent-provider.js";
import { loadQrels } from "./data.js";

/** Parse the common benchmark flags and select the registered development sample offline. */
export function prepareModelBenchmark(benchmark: "agent" | "claims", mockPairs: readonly AgentPair[] = []) {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean" },
      mock: { type: "boolean" },
      live: { type: "boolean" },
      "allow-remote": { type: "boolean" },
    },
  });
  if ([values["dry-run"], values.mock, values.live].filter(Boolean).length !== 1)
    throw new Error("Choose exactly one of --dry-run, --mock or --live");
  if (values["allow-remote"] && !values.live) throw new Error("--allow-remote is for live benchmarks");
  const mode = values.live ? "live" : values.mock ? "mock" : "dry";
  const endpoint = mode === "mock" ? undefined : resolveBenchmarkEndpoint(process.env);
  if (mode === "live" && endpoint?.provider !== "ollama" && !values["allow-remote"])
    throw new Error("Remote model benchmarks require --allow-remote");
  if (mode === "live" && (endpoint?.provider !== registration.provider || endpoint.model !== registration.model))
    throw new Error("Commit the chosen provider and pinned model in config/agent-2021.json before running");

  const promptFile = "prompts/" + benchmark + "-2021.md";
  const prompt = readFileSync(promptFile, "utf8").replace(/\r\n?/g, "\n");
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const pairsPerJudgment = benchmark === "agent" ? registration.pairsPerJudgment : registration.claimsPairsPerJudgment;
  const pairs = values.mock
    ? mockPairs
    : sampleAgentPairs(loadQrels("2021", undefined, registration.qrelsSha256), pairsPerJudgment);
  const repeats = mode !== "mock" && benchmark === "agent" ? registration.trialsPerArm : 1;
  const decisions = pairs.length * repeats;
  const requests = benchmark === "agent" ? decisions * 3 : decisions;
  const cost = endpoint ? benchmarkCost(endpoint, requests) : { requests: 0, maxAttempts: 0, estimatedProviderUsd: 0 };
  const identity = {
    benchmark,
    split: registration.split,
    seed: registration.seed,
    pairsPerJudgment,
    repeats,
    provider: endpoint?.provider ?? "mock",
    model: endpoint?.model ?? "synthetic-fixture",
    endpointHash: endpoint && hash(endpoint.base.href),
    providerHost: endpoint?.base.host,
    ...(endpoint?.responseModelAliases && { responseModelAliases: endpoint.responseModelAliases }),
    temperature: 0,
    contextTokens: registration.contextTokens,
    outputTokens: registration.outputTokens,
    promptHash: hash(prompt),
    sampleHash: hash(JSON.stringify(pairs)),
    sourceHash: registration.topicSha256,
    judgmentsHash: registration.qrelsSha256,
    registryHash: registration.registrySha256,
    responseContract: benchmark === "agent" ? "decision-and-rule-ids-v1" : "claims-text-v1",
  };
  const registrationHash = hash(JSON.stringify(identity));
  const protocol = {
    ...identity,
    registrationHash,
    pairs,
    ...cost,
    maxRequestUsd: endpoint?.maxRequestUsd ?? 0,
    ...(benchmark === "agent" && { decisionsPerArm: decisions }),
  };
  const dryRunPath = "results/" + benchmark + "-dry-run-2021.json";
  if (mode === "dry") {
    writeFileSync(dryRunPath, JSON.stringify(protocol, null, 2) + "\n");
    console.log(
      JSON.stringify(
        {
          provider: protocol.provider,
          model: protocol.model,
          ...cost,
          providerHost: protocol.providerHost,
          registrationHash,
          report: dryRunPath,
        },
        null,
        2,
      ),
    );
  }
  if (mode === "live") {
    const dirty = execFileSync(
      "git",
      [
        "status",
        "--porcelain",
        "--",
        promptFile,
        "config/agent-2021.json",
        "src/bench",
        "src/cli/" + benchmark + ".ts",
      ],
      { encoding: "utf8" },
    );
    if (dirty.trim()) throw new Error("Commit the registered prompt, configuration and harness before running");
    let registered: { registrationHash?: string; maxRequestUsd?: number };
    try {
      registered = JSON.parse(readFileSync(dryRunPath, "utf8")) as typeof registered;
    } catch {
      throw new Error("Generate the matching benchmark dry-run report before running");
    }
    if (
      protocol.registrationHash !== registered?.registrationHash ||
      protocol.maxRequestUsd !== registered.maxRequestUsd
    )
      throw new Error("The provider, model, prompt, sample and price ceiling must match the benchmark dry run");
  }
  const modelOptions = {
    environment: process.env,
    allowRemote: values["allow-remote"] ?? false,
    scope: { kind: "development" as const, benchmark, pairs },
    registrationHash,
  };
  const outputPath = "results/" + benchmark + (mode === "mock" ? "-mock" : "-2021-" + registrationHash) + ".json";
  if (mode === "live" && existsSync(outputPath)) throw new Error("This registered benchmark already has a result");
  const writeResult = (result: object) => {
    const output = { ...protocol, mode: mode === "mock" ? "fixture_mock" : "model_development", ...result };
    writeFileSync(outputPath, JSON.stringify(output, null, 2) + "\n", { flag: mode === "live" ? "wx" : "w" });
    console.log("Wrote " + outputPath);
  };
  return { mode, prompt, pairs, repeats, modelOptions, writeResult };
}
