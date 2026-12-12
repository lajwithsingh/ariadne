/** Fetch OpenRouter endpoint capabilities and make pinned, usage-accounted completions. */
import { z } from "zod";
import {
  fetchModelMetadata,
  modelBaseUrl,
  modelEndpoint,
  requestModelCompletion,
  type ReserveModelAttempt,
} from "./model-http.js";

/** The dated OpenRouter model for the registered compiler comparison. */
export const compilerModel = "deepseek/deepseek-v4.1-flash-1017";
/** Maximum number of generated tokens including any reasoning. */
export const outputTokenLimit = 2048;
const requestTimeoutMs = 90_000;

const price = z.string().min(1).transform(Number).pipe(z.number().finite().nonnegative());
const endpoints = z.object({
  data: z.object({
    id: z.literal(compilerModel),
    endpoints: z.array(
      z.object({
        tag: z.string(),
        context_length: z.number().int().positive(),
        max_prompt_tokens: z.number().int().positive().nullish(),
        max_completion_tokens: z.number().int().positive().nullish(),
        supported_parameters: z.array(z.string()),
        pricing: z.object({
          prompt: price,
          completion: price,
          request: price.optional(),
          internal_reasoning: price.optional(),
          input_cache_read: price.optional(),
          input_cache_write: price.optional(),
        }),
      }),
    ),
  }),
});
const completion = z.object({
  model: z.literal(compilerModel),
  choices: z
    .array(
      z.object({
        finish_reason: z.string(),
        message: z.object({ content: z.string().nullish() }),
      }),
    )
    .length(1),
  usage: z.object({
    prompt_tokens: z.number().int().nonnegative(),
    completion_tokens: z.number().int().nonnegative(),
    completion_tokens_details: z.object({ reasoning_tokens: z.number().int().nonnegative().nullish() }).nullish(),
    cost: z.number().finite().nonnegative(),
  }),
});

/** Model transport with a reservation hook that runs before each billable attempt. */
export interface CompilerModelClient {
  estimate(
    requests: number,
    inputTokens: number,
    concurrency: number,
  ): {
    estimatedUsd: number;
    estimatedDurationSeconds: number;
    outputTokensPerSecondAssumption: number;
    firstTokenSecondsAssumption: number;
  };
  request(
    system: string,
    input: string,
    reserve: ReserveModelAttempt,
  ): Promise<({ format: "json"; value: unknown } | { format: "truncated" | "invalid_json" }) & { raw: string | null }>;
}

/** Connect to the exact configured endpoint and use its pricing and capability metadata. */
export async function openRouterClient(config: {
  baseUrl: string;
  key?: string;
  model: string;
  provider: string;
  schema: object;
  retryDelayMs?: number;
  timeoutMs?: number;
}): Promise<CompilerModelClient> {
  if (config.model !== compilerModel) throw new Error("The compiler requires the registered dated model");
  const base = modelBaseUrl(config.baseUrl);
  const endpoint = (path: string) => modelEndpoint(base, path);
  const headers = config.key ? { Authorization: "Bearer " + config.key } : undefined;
  const http = { headers, timeoutMs: config.timeoutMs ?? requestTimeoutMs, retryDelayMs: config.retryDelayMs };
  const details = endpoints.safeParse(
    await fetchModelMetadata({ ...http, url: endpoint("models/" + compilerModel + "/endpoints") }),
  );
  if (!details.success) throw new Error("OpenRouter endpoint metadata is incomplete");
  const pinned = details.data.data.endpoints.filter(({ tag }) => tag === config.provider);
  if (!pinned.length) throw new Error("The selected provider tag is unavailable for the registered model");
  const supports = (parameter: string) =>
    pinned.every(({ supported_parameters }) => supported_parameters.includes(parameter));
  const structured = supports("structured_outputs");
  if (!structured && !supports("response_format"))
    throw new Error("The selected provider lacks structured output and JSON mode");
  const maxTokens = Math.min(
    outputTokenLimit,
    ...pinned.map((entry) => entry.max_completion_tokens ?? outputTokenLimit),
  );
  const ceiling = Math.max(
    ...pinned.map((entry) => {
      const p = entry.pricing;
      const inputRate = Math.max(p.prompt, p.input_cache_read ?? 0, p.input_cache_write ?? 0);
      return (
        (entry.max_prompt_tokens ?? entry.context_length) * inputRate +
        maxTokens * Math.max(p.completion, p.internal_reasoning ?? 0) +
        (p.request ?? 0)
      );
    }),
  );
  return {
    estimate(requests, inputTokens, concurrency) {
      const outputTokensPerSecondAssumption = 40;
      const firstTokenSecondsAssumption = 2;
      const estimatedUsd = Math.max(
        ...pinned.map(
          ({ pricing }) =>
            inputTokens * pricing.prompt +
            requests *
              (maxTokens * Math.max(pricing.completion, pricing.internal_reasoning ?? 0) + (pricing.request ?? 0)),
        ),
      );
      const estimatedDurationSeconds = Math.ceil(
        Math.ceil(requests / concurrency) * (firstTokenSecondsAssumption + maxTokens / outputTokensPerSecondAssumption),
      );
      return { estimatedUsd, estimatedDurationSeconds, outputTokensPerSecondAssumption, firstTokenSecondsAssumption };
    },
    async request(system, input, reserve) {
      if (!config.key) throw new Error("A private API key is required for model requests");
      const body = JSON.stringify({
        model: compilerModel,
        provider: { only: [config.provider], allow_fallbacks: false, require_parameters: true },
        temperature: 0,
        max_tokens: maxTokens,
        ...(supports("reasoning") && { reasoning: { effort: "none", exclude: true } }),
        usage: { include: true },
        messages: [
          {
            role: "system",
            content: structured ? system : `${system}\nJSON schema:\n${JSON.stringify(config.schema)}`,
          },
          { role: "user", content: input },
        ],
        response_format: structured
          ? { type: "json_schema", json_schema: { name: "compile_rule", strict: false, schema: config.schema } }
          : { type: "json_object" },
      });
      return requestModelCompletion<Awaited<ReturnType<CompilerModelClient["request"]>>>(
        { ...http, url: endpoint("chat/completions"), body, budget: { reserve, ceiling } },
        (received) => {
          const result = completion.safeParse(received);
          if (!result.success) throw new Error("OpenRouter response lacks verified model output or billed usage");
          const {
            usage,
            choices: [choice],
          } = result.data;
          const raw = choice.message.content ?? null;
          const billed = {
            inputTokens: usage.prompt_tokens,
            outputTokens: usage.completion_tokens,
            reasoningTokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
            usd: usage.cost,
          };
          if (choice.finish_reason === "length") return { value: { format: "truncated", raw }, usage: billed };
          if (choice.finish_reason !== "stop" || !raw) return { value: { format: "invalid_json", raw }, usage: billed };
          try {
            return { value: { format: "json", value: JSON.parse(raw) as unknown, raw }, usage: billed };
          } catch {
            return { value: { format: "invalid_json", raw }, usage: billed };
          }
        },
      );
    },
  };
}
