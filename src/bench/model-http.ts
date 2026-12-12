/** Shared HTTP transport for benchmark and offline compiler models. */
import { setTimeout as delay } from "node:timers/promises";

const retryable = new Set([429, 500, 502, 503, 504]);

/** Maximum number of billable attempts made for a single completion. */
export const modelHttpAttempts = 3;

/** Distinguish provider-reported output truncation from an invalid final answer. */
export function isTruncatedReply({ finishReason }: { finishReason?: string }): boolean {
  return finishReason === "length" || finishReason === "max_tokens" || finishReason === "model_context_window_exceeded";
}

/** Usage recorded by the shared model budget journal. */
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  usd: number;
}

/** Reserve an attempt before sending it, then settle only a verified response. */
export type ReserveModelAttempt = (usd: number) => Promise<(usage: ModelUsage) => Promise<void>>;

/** Parse a model base URL without exposing invalid input or accepting credential-bearing URLs. */
export function modelBaseUrl(value: string): URL {
  const url = URL.parse(value);
  if (
    !url ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("Invalid model base URL. Use HTTPS or HTTP on 127.0.0.1.");
  }
  return url;
}

/** Append an API path to a validated provider base. */
export function modelEndpoint(base: URL, path: string): URL {
  return new URL(base.pathname.replace(/\/$/, "") + "/" + path, base.origin);
}

interface ModelHttp {
  url: URL;
  headers?: Record<string, string>;
  body?: object | string;
  timeoutMs: number;
  retryDelayMs?: number;
}

/** Make a JSON metadata request with the same privacy boundary as completions. */
export async function fetchModelMetadata(options: ModelHttp): Promise<unknown> {
  return requestJson(options, false);
}

/** Send a completion with bounded retries and reserve each potentially billable attempt. */
export async function requestModelCompletion<T>(
  options: ModelHttp & { budget?: { reserve: ReserveModelAttempt; ceiling: number } },
  decode: (data: unknown) => { value: T; usage: ModelUsage },
): Promise<T> {
  const attempts = options.budget ? modelHttpAttempts : 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const settle = options.budget && (await options.budget.reserve(options.budget.ceiling));
    const response = await requestJson(options, attempt < attempts - 1);
    if (response === undefined) {
      await delay((options.retryDelayMs ?? 500) * 2 ** attempt);
      continue;
    }
    const { value, usage } = decode(response);
    if (settle) await settle(usage);
    return value;
  }
  throw new Error("Model request retry limit reached");
}

async function requestJson({ url, headers, body, timeoutMs }: ModelHttp, canRetry: boolean): Promise<unknown> {
  let response: Response;
  let decoded: unknown;
  try {
    response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : body && JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) decoded = (await response.json()) as unknown;
  } catch (error) {
    if (canRetry && error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) return;
    throw new Error("Model request failed or returned unreadable JSON");
  }
  if (response.ok) return decoded;
  await response.body?.cancel().catch(() => undefined);
  if (canRetry && retryable.has(response.status)) return;
  throw new Error("Model request returned HTTP " + response.status);
}
