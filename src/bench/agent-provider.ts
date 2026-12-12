/** Resolve a registered benchmark model, enforce egress and adapt the provider's chat format. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import registration from "../../config/agent-2021.json" with { type: "json" };
import { openCompilerBudget } from "./compiler-budget.js";
import { benchmarkUserInput, loadAgentStudy, sampleAgentPairs, type AgentPair, type BenchmarkStudy } from "./agent.js";
import { dataDir, loadQrels } from "./data.js";
import { fileFingerprint } from "./manifest.js";
import type { DemoSeed } from "../web/engine.js";
import { modelBaseUrl, modelEndpoint, modelHttpAttempts, requestModelCompletion } from "./model-http.js";

const providers = z.enum(["ollama", "openai-compatible", "anthropic"]);
const loopback = new URL("http://127.0.0.1:11434");
const anthropicBase = new URL("https://api.anthropic.com/v1");
const scalar = z.int().nonnegative();
const price = z.number().finite().nonnegative();
const jsonRecord = z.record(z.string(), z.unknown());
const finishReason = z.enum([
  "stop",
  "length",
  "tool_calls",
  "content_filter",
  "function_call",
  "error",
  "end_turn",
  "max_tokens",
  "stop_sequence",
  "tool_use",
  "pause_turn",
  "refusal",
  "model_context_window_exceeded",
  "load",
  "unload",
  "other",
]);

const modelTool = {
  name: "explain_trial",
  description: "Return the graph assessment for the presented trial and note.",
};
const parameters = { type: "object", properties: {}, additionalProperties: false };

const toolCall = z.object({
  id: z.string().optional(),
  function: z.object({ name: z.string(), arguments: jsonRecord }),
});

/** A provider-independent tool request, including the provider's correlation ID when supplied. */
export type BenchmarkToolCall = z.infer<typeof toolCall>;

/** An in-memory request or tool result. It can contain registered benchmark text. */
export type BenchmarkMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls: readonly BenchmarkToolCall[] }
  | { role: "tool"; content: string; tool_name: string; toolCallId?: string };

/** The transient reply and token counts used by both benchmark harnesses. */
export interface BenchmarkReply {
  content: string;
  toolCalls: BenchmarkToolCall[];
  inputTokens: number;
  outputTokens: number;
  finishReason?: z.infer<typeof finishReason>;
}

/** The common request surface for the paired agent and chatbot benchmarks. */
export type BenchmarkModel = (
  messages: readonly BenchmarkMessage[],
  allowTool: boolean,
  structured?: boolean,
) => Promise<BenchmarkReply>;

/** Allowed model traffic originates from the registered 2021 sample or the bundled synthetic seed. */
export type BenchmarkScope =
  | { kind: "development"; benchmark: "agent" | "claims"; pairs: readonly AgentPair[] }
  | { kind: "fixture"; benchmark: "agent" | "claims" }
  | { kind: "unregistered" };

/** Resolved model identity, endpoint and conservative per-attempt spend ceiling. */
export interface BenchmarkEndpoint {
  provider: z.infer<typeof providers>;
  model: string;
  base: URL;
  maxRequestUsd: number;
  responseModelAliases?: string[];
}

const ollama = z.object({
  message: z.object({ content: z.string(), tool_calls: z.array(toolCall).default([]) }),
  prompt_eval_count: scalar.default(0),
  eval_count: scalar.default(0),
  done_reason: z.string().nullish(),
});
const openai = z.object({
  model: z.string(),
  choices: z.tuple([
    z.object({
      finish_reason: z.string().nullish(),
      message: z.object({
        content: z.string().nullish(),
        tool_calls: z
          .array(
            z.object({
              id: z.string(),
              type: z.literal("function"),
              function: z.object({ name: z.string(), arguments: z.string() }),
            }),
          )
          .default([]),
      }),
    }),
  ]),
  usage: z.object({
    prompt_tokens: scalar,
    completion_tokens: scalar,
    completion_tokens_details: z.object({ reasoning_tokens: scalar.nullish() }).nullish(),
    cost: price.nullish(),
  }),
});
const anthropic = z.object({
  model: z.string(),
  stop_reason: z.string().nullish(),
  content: z.array(
    z.union([
      z.object({ type: z.literal("text"), text: z.string() }),
      z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: jsonRecord }),
    ]),
  ),
  usage: z.object({
    input_tokens: scalar,
    output_tokens: scalar,
    cache_creation_input_tokens: scalar.nullish(),
    cache_read_input_tokens: scalar.nullish(),
  }),
});

function safeFinishReason(value: string | null | undefined): BenchmarkReply["finishReason"] {
  return value ? (finishReason.safeParse(value).data ?? "other") : undefined;
}

function parseArguments(raw: string): Record<string, unknown> | undefined {
  try {
    return jsonRecord.safeParse(JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
}

function correlatedId(id: string | undefined): string {
  if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("Model returned an invalid tool correlation ID");
  return id;
}

function openAiMessages(messages: readonly BenchmarkMessage[]) {
  return messages.map((message) => {
    const { role, content } = message;
    if (role === "tool") return { role, content, tool_call_id: correlatedId(message.toolCallId) };
    if (role === "assistant")
      return {
        role,
        content: content || null,
        tool_calls: message.tool_calls.map(({ id, function: call }) => ({
          id: correlatedId(id),
          type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.arguments) },
        })),
      };
    return { role, content };
  });
}

function anthropicMessages(messages: readonly BenchmarkMessage[]) {
  return messages.flatMap<{ role: string; content: object[] }>((message) => {
    const { role, content } = message;
    switch (role) {
      case "system":
        return [];
      case "assistant":
        return [
          {
            role,
            content: message.tool_calls.map(({ id, function: call }) => ({
              type: "tool_use",
              id: correlatedId(id),
              name: call.name,
              input: call.arguments,
            })),
          },
        ];
      case "tool":
        return [
          { role: "user", content: [{ type: "tool_result", tool_use_id: correlatedId(message.toolCallId), content }] },
        ];
      case "user":
        return [{ role, content: [{ type: "text", text: content }] }];
    }
  });
}

function openAiRequest(
  base: URL,
  model: string,
  messages: readonly BenchmarkMessage[],
  allowTool: boolean,
  structured: boolean,
) {
  const router = base.hostname === "openrouter.ai";
  return {
    model,
    messages: openAiMessages(messages),
    temperature: 0,
    stream: false,
    ...(base.hostname === "api.openai.com"
      ? { max_completion_tokens: registration.outputTokens }
      : { max_tokens: registration.outputTokens }),
    ...(router && { provider: { require_parameters: true }, reasoning: { effort: "none", exclude: true } }),
    ...(structured && { response_format: { type: "json_object" } }),
    ...(allowTool && { tools: [{ type: "function", function: { ...modelTool, parameters } }], tool_choice: "auto" }),
  };
}

function anthropicRequest(model: string, messages: readonly BenchmarkMessage[], allowTool: boolean) {
  const hasToolHistory = messages.some(({ role }) => role === "tool" || role === "assistant");
  return {
    model,
    system: messages[0].role === "system" ? messages[0].content : undefined,
    messages: anthropicMessages(messages),
    temperature: 0,
    stream: false,
    max_tokens: registration.outputTokens,
    ...((allowTool || hasToolHistory) && {
      tools: [{ ...modelTool, input_schema: parameters }],
      tool_choice: allowTool ? { type: "auto", disable_parallel_tool_use: true } : { type: "none" },
    }),
  };
}

function ollamaRequest(model: string, messages: readonly BenchmarkMessage[], allowTool: boolean, structured: boolean) {
  return {
    model,
    messages: messages.map((message) => {
      if (message.role === "tool")
        return { role: message.role, content: message.content, tool_name: message.tool_name };
      return message;
    }),
    stream: false,
    think: false,
    ...(structured && { format: "json" }),
    ...(allowTool && { tools: [{ type: "function", function: { ...modelTool, parameters } }] }),
    options: { temperature: 0, num_ctx: registration.contextTokens, num_predict: registration.outputTokens },
  };
}

/** Resolve provider settings without I/O or credentials so dry runs can plan fully offline. */
export function resolveBenchmarkEndpoint(environment: NodeJS.ProcessEnv): BenchmarkEndpoint {
  const selection = providers.safeParse(environment.ARIADNE_AGENT_PROVIDER ?? registration.provider);
  if (!selection.success) throw new Error("Choose ollama, openai-compatible or anthropic in ARIADNE_AGENT_PROVIDER");
  const provider = selection.data;
  const model = environment.ARIADNE_LLM_MODEL ?? (provider === registration.provider ? registration.model : "");
  if (!pinnedModelId(model)) throw new Error("Set ARIADNE_LLM_MODEL to a pinned model ID without the latest alias");
  if (provider === "ollama") return { provider, model, base: loopback, maxRequestUsd: 0 };
  const base = provider === "anthropic" ? anthropicBase : modelBaseUrl(environment.ARIADNE_LLM_BASE_URL ?? "");
  const maxRequestUsd = Number(environment.ARIADNE_AGENT_MAX_REQUEST_USD ?? "");
  if (!Number.isFinite(maxRequestUsd) || maxRequestUsd <= 0)
    throw new Error("Set ARIADNE_AGENT_MAX_REQUEST_USD to a positive provider-verified price ceiling per attempt");
  const rawAliases = environment.ARIADNE_AGENT_RESPONSE_MODEL_ALIASES;
  if (!rawAliases) return { provider, model, base, maxRequestUsd };
  const responseModelAliases = [...new Set(rawAliases.split(",").map((alias) => alias.trim()))].sort();
  if (provider !== "openai-compatible" || responseModelAliases.some((alias) => !pinnedModelId(alias)))
    throw new Error("Response model aliases require exact pinned IDs on an OpenAI-compatible endpoint");
  return { provider, model, base, maxRequestUsd, responseModelAliases };
}

function pinnedModelId(model: string): boolean {
  return (
    /^[A-Za-z0-9][A-Za-z0-9_./:-]{0,159}$/.test(model) &&
    !/(?:^|[-_/:])latest(?:$|[-_/:])/i.test(model) &&
    !/(?:^|\/)(?:auto|default)$/i.test(model)
  );
}

/** Bound the offline estimate by reserving the worst case for every potential retry. */
export function benchmarkCost(endpoint: BenchmarkEndpoint, requests: number) {
  const maxAttempts = requests * (endpoint.provider === "ollama" ? 1 : modelHttpAttempts);
  const estimatedProviderUsd = maxAttempts * endpoint.maxRequestUsd;
  if (!Number.isFinite(estimatedProviderUsd)) throw new Error("Benchmark cost estimate is out of range");
  return { requests, maxAttempts, estimatedProviderUsd };
}

async function authoriseRemote(scope: Exclude<BenchmarkScope, { kind: "unregistered" }>, dir: string) {
  const { benchmark } = scope;
  const prompt = readFileSync(new URL("../../prompts/" + benchmark + "-2021.md", import.meta.url), "utf8").replace(
    /\r\n?/g,
    "\n",
  );
  const expected = new Set<string>();
  let study: BenchmarkStudy | undefined;
  if (scope.kind === "development") {
    const size = benchmark === "agent" ? registration.pairsPerJudgment : registration.claimsPairsPerJudgment;
    const pairs = sampleAgentPairs(loadQrels("2021", dir, registration.qrelsSha256), size);
    if (JSON.stringify(pairs) !== JSON.stringify(scope.pairs))
      throw new Error("The public benchmark sample differs from its registration");
    const catalog = await fileFingerprint(join(dir, "trials-judged.jsonl.gz"));
    if (catalog.sha256 !== registration.registrySha256)
      throw new Error("The trial catalog differs from the registered public snapshot");
    study = await loadAgentStudy(pairs, dir);
    for (const { topic, trial } of pairs) {
      const note = study.notes.get(topic);
      if (!note) throw new Error("A registered benchmark note is missing");
      const rules = study.seed.rules.filter((item) => item.trial === trial);
      expected.add(benchmarkUserInput(benchmark, trial, note, rules));
    }
  } else {
    const bytes = readFileSync(new URL("../../web/data/demo.json", import.meta.url));
    if (createHash("sha256").update(bytes).digest("hex") !== registration.fixtureSha256)
      throw new Error("The bundled synthetic fixture differs from its registered hash");
    const seed = JSON.parse(bytes.toString("utf8")) as DemoSeed;
    for (const sample of seed.cases) {
      for (const trial of sample.pool) {
        const rules = seed.rules.filter((item) => item.trial === trial);
        expected.add(benchmarkUserInput(benchmark, trial, sample.text, rules));
      }
    }
  }
  const assertAllowed = (messages: readonly BenchmarkMessage[]) => {
    if (
      messages[0]?.role !== "system" ||
      messages[0].content !== prompt ||
      messages[1]?.role !== "user" ||
      !expected.has(messages[1].content)
    )
      throw new Error("Remote model input does not match the registered benchmark case");
    if (messages.length === 2) return;
    const assistant = messages[2];
    const evidence = messages[3];
    if (
      benchmark !== "agent" ||
      messages.length !== 4 ||
      assistant?.role !== "assistant" ||
      assistant.content !== "" ||
      evidence?.role !== "tool" ||
      evidence.tool_name !== modelTool.name
    )
      throw new Error("Remote model input has an unsupported benchmark message sequence");
    const [call] = assistant.tool_calls;
    if (
      assistant.tool_calls.length !== 1 ||
      call.function.name !== modelTool.name ||
      Object.keys(call.function.arguments).length !== 0 ||
      call.id !== evidence.toolCallId
    )
      throw new Error("Remote model input has an unsupported benchmark tool result");
  };
  return { study, assertAllowed };
}

function decodeOllama(data: unknown) {
  const parsed = ollama.safeParse(data);
  if (!parsed.success) throw new Error("Ollama returned an unsupported benchmark response");
  const { message, prompt_eval_count: inputTokens, eval_count: outputTokens } = parsed.data;
  return {
    value: {
      content: message.content,
      toolCalls: message.tool_calls,
      inputTokens,
      outputTokens,
      finishReason: safeFinishReason(parsed.data.done_reason),
    },
    usage: { inputTokens, outputTokens, reasoningTokens: 0, usd: 0 },
  };
}

function decodeOpenAi(data: unknown, { model, responseModelAliases, maxRequestUsd }: BenchmarkEndpoint) {
  const parsed = openai.safeParse(data);
  if (!parsed.success) throw new Error("Chat Completions returned an unsupported benchmark response");
  if (parsed.data.model !== model && !responseModelAliases?.includes(parsed.data.model))
    throw new Error("Provider returned a different model from the registration");
  const {
    choices: [{ message, finish_reason }],
    usage,
  } = parsed.data;
  const toolCalls = message.tool_calls.flatMap(({ id, function: call }) => {
    const args = parseArguments(call.arguments);
    return args ? [{ id: correlatedId(id), function: { name: call.name, arguments: args } }] : [];
  });
  const inputTokens = usage.prompt_tokens;
  const outputTokens = usage.completion_tokens;
  return {
    value: {
      content: message.content ?? "",
      toolCalls,
      inputTokens,
      outputTokens,
      finishReason: safeFinishReason(finish_reason),
    },
    usage: {
      inputTokens,
      outputTokens,
      reasoningTokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
      usd: usage.cost ?? maxRequestUsd,
    },
  };
}

function decodeAnthropic(data: unknown, { model, maxRequestUsd }: BenchmarkEndpoint) {
  const parsed = anthropic.safeParse(data);
  if (!parsed.success) throw new Error("Anthropic returned an unsupported benchmark response");
  if (parsed.data.model !== model) throw new Error("Provider returned a different model from the registration");
  const { content, usage } = parsed.data;
  const inputTokens =
    usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  const outputTokens = usage.output_tokens;
  const toolCalls = content.flatMap((block) =>
    block.type === "tool_use"
      ? [{ id: correlatedId(block.id), function: { name: block.name, arguments: block.input } }]
      : [],
  );
  return {
    value: {
      content: content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join(""),
      toolCalls,
      inputTokens,
      outputTokens,
      finishReason: safeFinishReason(parsed.data.stop_reason),
    },
    usage: { inputTokens, outputTokens, reasoningTokens: 0, usd: maxRequestUsd },
  };
}

/** Run one provider session with a shared budget journal and a preflight disclosure of the remote host. */
export async function withBenchmarkModel<T>(
  options: {
    scope: BenchmarkScope;
    allowRemote: boolean;
    registrationHash: string;
    environment: NodeJS.ProcessEnv;
    dir?: string;
  },
  run: (request: BenchmarkModel, study?: BenchmarkStudy) => Promise<T>,
): Promise<T> {
  const { scope, allowRemote, environment, registrationHash, dir = dataDir() } = options;
  const endpoint = resolveBenchmarkEndpoint(environment);
  const { provider, model, base, maxRequestUsd } = endpoint;
  const http = { timeoutMs: 180_000 };
  if (provider === "ollama")
    return run((messages, tools, structured = true) =>
      requestModelCompletion(
        {
          ...http,
          url: modelEndpoint(base, "api/chat"),
          body: ollamaRequest(model, messages, tools, structured),
        },
        decodeOllama,
      ),
    );

  if (!allowRemote) throw new Error("Remote model benchmarks require --allow-remote");
  if (scope.kind !== "development" && scope.kind !== "fixture")
    throw new Error("Remote models require registered public benchmark inputs");
  const keyVariable = provider === "anthropic" ? "ANTHROPIC_API_KEY" : "ARIADNE_LLM_API_KEY";
  const key = environment[keyVariable]?.trim();
  if (!key) throw new Error("Set " + keyVariable + " to run the chosen remote benchmark");
  const cap = Number(environment.ARIADNE_MAX_USD);
  if (!Number.isFinite(cap) || cap <= 0) throw new Error("Set ARIADNE_MAX_USD to a positive project budget");
  if (!/^[a-f0-9]{64}$/.test(registrationHash)) throw new Error("The benchmark registration hash is invalid");
  const { study, assertAllowed } = await authoriseRemote(scope, dir);
  const budget = await openCompilerBudget(dir, cap, "benchmark:" + registrationHash);
  try {
    console.log("Remote benchmark provider host: " + base.host);
    const headers: Record<string, string> =
      provider === "anthropic"
        ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
        : { authorization: "Bearer " + key };
    return await run(async (messages, tools, structured = true) => {
      assertAllowed(messages);
      const api =
        provider === "anthropic"
          ? {
              url: modelEndpoint(base, "messages"),
              body: anthropicRequest(model, messages, tools),
              decode: decodeAnthropic,
            }
          : {
              url: modelEndpoint(base, "chat/completions"),
              body: openAiRequest(base, model, messages, tools, structured),
              decode: decodeOpenAi,
            };
      return requestModelCompletion(
        { ...http, url: api.url, headers, body: api.body, budget: { reserve: budget.reserve, ceiling: maxRequestUsd } },
        (value) => api.decode(value, endpoint),
      );
    }, study);
  } finally {
    await budget.close();
  }
}
