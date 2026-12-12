import { readFileSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { benchmarkUserInput } from "../../src/bench/agent.js";
import {
  benchmarkCost,
  resolveBenchmarkEndpoint,
  withBenchmarkModel,
  type BenchmarkMessage,
  type BenchmarkScope,
} from "../../src/bench/agent-provider.js";
import { openCompilerBudget, readCompilerUsage } from "../../src/bench/compiler-budget.js";
import { measureClaimAnswers } from "../../src/bench/claims.js";
import type { DemoSeed } from "../../src/web/engine.js";

const model = "test-model-2026-12-01";
const secret = "synthetic-test-key-omit-from-output";
const runHash = "a".repeat(64);
const fromFixture = { kind: "fixture", benchmark: "agent" } as const;
const seed = JSON.parse(readFileSync("web/data/demo.json", "utf8")) as DemoSeed;
const trial = seed.cases[0].pool[0];
const note = seed.cases[0].text;
const prompt = readFileSync("prompts/agent-2021.md", "utf8").replace(/\r\n?/g, "\n");
const first: BenchmarkMessage[] = [
  { role: "system", content: prompt },
  {
    role: "user",
    content: benchmarkUserInput(
      "agent",
      trial,
      note,
      seed.rules.filter((rule) => rule.trial === trial),
    ),
  },
];
const baseEnvironment = {
  ARIADNE_AGENT_PROVIDER: "openai-compatible",
  ARIADNE_LLM_BASE_URL: "https://example.test/api/v1",
  ARIADNE_LLM_MODEL: model,
  ARIADNE_LLM_API_KEY: secret,
  ANTHROPIC_API_KEY: secret,
  ARIADNE_AGENT_MAX_REQUEST_USD: "0.125",
  ARIADNE_MAX_USD: "2",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mockServer(
  replies: readonly { status?: number; body: object | string; location?: string }[],
  run: (url: string, received: { path: string; headers: Record<string, unknown>; body: unknown }[]) => Promise<void>,
) {
  const received: { path: string; headers: Record<string, unknown>; body: unknown }[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const reply = replies[received.length];
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        tools?: unknown[];
        tool_choice?: { type: string };
        messages?: { content: unknown }[];
      };
      received.push({
        path: req.url ?? "",
        headers: req.headers,
        body,
      });
      if (
        req.url?.endsWith("/messages") &&
        body.messages?.some(
          ({ content }) =>
            Array.isArray(content) &&
            content.some((block: { type?: string }) => block.type === "tool_use" || block.type === "tool_result"),
        ) &&
        (!body.tools?.length || body.tool_choice?.type !== "none")
      ) {
        res.writeHead(400, { "content-type": "application/json" }).end("{}");
        return;
      }
      res.writeHead(reply?.status ?? 200, {
        "content-type": "application/json",
        ...(reply?.location && { location: reply.location }),
      });
      res.end(typeof reply?.body === "string" ? reply.body : JSON.stringify(reply?.body ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Fixture server did not bind");
    await run("http://127.0.0.1:" + address.port, received);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

const final = '{"decision":"uncertain","ruleIds":[]}';
const openAiReply = (message: object, cost?: number, finish_reason = "stop", servedModel = model) => ({
  model: servedModel,
  choices: [{ message, finish_reason }],
  usage: { prompt_tokens: 5, completion_tokens: 2, cost },
});
const anthropicReply = (content: object[], stop_reason = "end_turn") => ({
  model,
  content,
  stop_reason,
  usage: { input_tokens: 4, cache_read_input_tokens: 1, output_tokens: 2 },
});

function sessionOptions(
  dir: string,
  environment: NodeJS.ProcessEnv = baseEnvironment,
  scope: BenchmarkScope = fromFixture,
) {
  return { scope, allowRemote: true, registrationHash: runHash, environment, dir };
}

test("resolves only supported providers and estimates retries without network or keys", () => {
  const fetch = vi.fn(() => {
    throw new Error("Unexpected model network request");
  });
  vi.stubGlobal("fetch", fetch);
  const env = { ...baseEnvironment, ARIADNE_LLM_API_KEY: undefined, ANTHROPIC_API_KEY: undefined };
  const local = { ARIADNE_AGENT_PROVIDER: "ollama", ARIADNE_LLM_MODEL: "qwen3:8b" };
  expect(resolveBenchmarkEndpoint(local)).toMatchObject({ provider: "ollama", model: "qwen3:8b", maxRequestUsd: 0 });
  expect(
    resolveBenchmarkEndpoint({ ...baseEnvironment, ARIADNE_AGENT_PROVIDER: undefined, ARIADNE_LLM_MODEL: undefined }),
  ).toMatchObject({
    provider: "openai-compatible",
    model: "deepseek/deepseek-v4.1-flash-1017",
  });
  expect(() => resolveBenchmarkEndpoint({})).toThrow("Invalid model base URL");
  expect(resolveBenchmarkEndpoint({ ...env, ARIADNE_AGENT_PROVIDER: "anthropic" }).base.host).toBe("api.anthropic.com");
  expect(benchmarkCost(resolveBenchmarkEndpoint(env), 10)).toEqual({
    requests: 10,
    maxAttempts: 30,
    estimatedProviderUsd: 3.75,
  });
  expect(benchmarkCost(resolveBenchmarkEndpoint(local), 10)).toEqual({
    requests: 10,
    maxAttempts: 10,
    estimatedProviderUsd: 0,
  });
  expect(() => resolveBenchmarkEndpoint({ ...env, ARIADNE_AGENT_PROVIDER: "codex" })).toThrow("ARIADNE_AGENT_PROVIDER");
  expect(() => resolveBenchmarkEndpoint({ ...env, ARIADNE_LLM_MODEL: "claude-test-latest" })).toThrow("pinned");
  expect(() => resolveBenchmarkEndpoint({ ...env, ARIADNE_LLM_BASE_URL: "http://example.test" })).toThrow("Invalid");
  expect(() => resolveBenchmarkEndpoint({ ...env, ARIADNE_AGENT_MAX_REQUEST_USD: "0" })).toThrow("price ceiling");
  expect(fetch).not.toHaveBeenCalled();
});

test("refuses remote access without opt-in, registered input, a key and a budget", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ariadne-agent-refuse-"));
  const fetch = vi.fn(() => {
    throw new Error("Unexpected model network request");
  });
  const run = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const options = sessionOptions(dir);
  await expect(withBenchmarkModel({ ...options, allowRemote: false }, run)).rejects.toThrow("--allow-remote");
  await expect(withBenchmarkModel({ ...options, scope: { kind: "unregistered" } }, run)).rejects.toThrow(
    "registered public",
  );
  for (const key of [undefined, "  "]) {
    await expect(
      withBenchmarkModel({ ...options, environment: { ...baseEnvironment, ARIADNE_LLM_API_KEY: key } }, run),
    ).rejects.toThrow("Set ARIADNE_LLM_API_KEY to run the chosen remote benchmark");
  }
  await expect(
    withBenchmarkModel(
      {
        ...options,
        environment: { ...baseEnvironment, ARIADNE_AGENT_PROVIDER: "anthropic", ANTHROPIC_API_KEY: undefined },
      },
      run,
    ),
  ).rejects.toThrow("ANTHROPIC_API_KEY");
  for (const cap of [undefined, "0", "-1", "Infinity", "invalid"]) {
    await expect(
      withBenchmarkModel({ ...options, environment: { ...baseEnvironment, ARIADNE_MAX_USD: cap } }, run),
    ).rejects.toThrow("ARIADNE_MAX_USD");
  }
  await writeFile(join(dir, "qrels2021.txt"), "this is not the pinned 2021 file");
  await expect(
    withBenchmarkModel({ ...options, scope: { kind: "development", benchmark: "agent", pairs: [] } }, run),
  ).rejects.toThrow("registered benchmark fingerprint");
  await expect(readFile(join(dir, "compiler-usage.jsonl"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(run).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test.each(["openai-compatible", "anthropic", "ollama"] as const)(
  "sends one consistent response contract and correlates tool results for %s",
  async (provider) => {
    const id = "call_registered_1";
    const open = provider === "openai-compatible";
    const claude = provider === "anthropic";
    const direct = open
      ? openAiReply({ content: final })
      : claude
        ? anthropicReply([{ type: "text", text: final }])
        : { message: { content: final }, eval_count: 2, prompt_eval_count: 5 };
    const tool = { name: "explain_trial", arguments: {} };
    const toolReply = open
      ? openAiReply({
          content: null,
          tool_calls: [{ id, type: "function", function: { ...tool, arguments: "{}" } }],
        })
      : claude
        ? anthropicReply([{ type: "tool_use", id, name: tool.name, input: {} }], "tool_use")
        : {
            message: { content: "", tool_calls: [{ function: tool }] },
            eval_count: 2,
            prompt_eval_count: 5,
          };
    await mockServer([{ body: direct }, { body: toolReply }, { body: direct }], async (url, received) => {
      const dir = await mkdtemp(join(tmpdir(), "ariadne-agent-wire-"));
      const environment = { ...baseEnvironment, ARIADNE_AGENT_PROVIDER: provider, ARIADNE_LLM_BASE_URL: url + "/v1" };
      const originalFetch = globalThis.fetch;
      const fetch = vi.fn<typeof globalThis.fetch>((destination, init) => {
        const parsed = destination as URL;
        if (!open) expect(parsed.host).toBe(claude ? "api.anthropic.com" : "127.0.0.1:11434");
        expect(init?.redirect).toBe("error");
        return originalFetch(url + parsed.pathname, init);
      });
      vi.stubGlobal("fetch", fetch);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await withBenchmarkModel(sessionOptions(dir, environment), async (ask) => {
        expect(await ask(first, false)).toMatchObject({ content: final, inputTokens: 5, outputTokens: 2 });
        const [call] = (await ask(first, true)).toolCalls;
        expect(call).toEqual(open || claude ? { id, function: tool } : { function: tool });
        const evidence = '{"state":"needs_checking"}';
        expect(
          await ask(
            [
              ...first,
              { role: "assistant", content: "", tool_calls: [call] },
              { role: "tool", content: evidence, toolCallId: call.id, tool_name: tool.name },
            ],
            false,
          ),
        ).toMatchObject({ content: final });
      });
      if (open || claude) {
        expect(log).toHaveBeenCalledWith(
          "Remote benchmark provider host: " + (open ? new URL(url).host : "api.anthropic.com"),
        );
      } else expect(log).not.toHaveBeenCalled();
      expect(received.map(({ path }) => path)).toEqual(
        Array(3).fill(open ? "/v1/chat/completions" : claude ? "/v1/messages" : "/api/chat"),
      );
      if (open) {
        const common = { model, temperature: 0, max_tokens: 384, response_format: { type: "json_object" } };
        for (const entry of received) expect(entry.body).toMatchObject(common);
        expect(received[0].headers.authorization).toBe("Bearer " + secret);
        expect(received[0].body).not.toHaveProperty("tools");
        expect(received[1].body).toHaveProperty("tools.0.function.name", tool.name);
        expect(received[2].body).toHaveProperty("messages.3.tool_call_id", id);
      } else if (claude) {
        for (const entry of received)
          expect(entry.body).toMatchObject({ model, temperature: 0, max_tokens: 384, system: prompt });
        expect(received[0].headers["x-api-key"]).toBe(secret);
        expect(received[0].headers["anthropic-version"]).toBe("2023-06-01");
        expect(received[1].body).toHaveProperty("tools.0.name", tool.name);
        expect(received[1].body).toHaveProperty("tool_choice.type", "auto");
        expect(received[2].body).toHaveProperty("tools.0.name", tool.name);
        expect(received[2].body).toHaveProperty("tool_choice.type", "none");
        expect(received[2].body).toHaveProperty("messages.2.content.0.tool_use_id", id);
      } else {
        for (const entry of received)
          expect(entry.body).toMatchObject({ model, format: "json", options: { temperature: 0, num_predict: 384 } });
        expect(received[1].body).toHaveProperty("tools.0.function.name", tool.name);
        expect(received[2].body).toHaveProperty("messages.3.tool_name", tool.name);
      }
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
      expect(JSON.stringify(log.mock.calls)).not.toContain(note);
    });
  },
);

test("rejects changed fixture input and enforces the cap against earlier compiler spend", async () => {
  await mockServer([{ body: openAiReply({ content: final }) }], async (url, received) => {
    const dir = await mkdtemp(join(tmpdir(), "ariadne-agent-cap-"));
    const environment = { ...baseEnvironment, ARIADNE_LLM_BASE_URL: url, ARIADNE_MAX_USD: "0.25" };
    const compiler = await openCompilerBudget(dir, 0.25, "compiler-history");
    await compiler.reserve(0.125);
    await compiler.close();
    await withBenchmarkModel(sessionOptions(dir, environment), async (ask) => {
      const unregistered: BenchmarkMessage[][] = [
        [],
        [first[0]],
        [{ role: "user", content: prompt }, first[1]],
        [{ role: "system", content: "Different prompt" }, first[1]],
        [first[0], { role: "system", content: first[1].content }],
        [first[0], { role: "user", content: first[1].content + " changed" }],
      ];
      for (const messages of unregistered)
        await expect(ask(messages, false)).rejects.toThrow("registered benchmark case");
      expect(received).toHaveLength(0);
      await ask(first, false);
      await expect(ask(first, false)).rejects.toThrow("budget reached");
      expect(received).toHaveLength(1);
    });
    const journal = await readFile(join(dir, "compiler-usage.jsonl"), "utf8");
    expect(journal).not.toContain(note);
    expect(journal).not.toContain(prompt);
    expect(journal).not.toContain(secret);
    expect(await readCompilerUsage(dir, "benchmark:" + runHash)).toMatchObject({
      requests: 1,
      usd: 0.125,
      projectReservedAndBilledUsd: 0.25,
    });
  });
});

test("claim completion uses prose and writes only categories, identifiers and usage", async () => {
  await mockServer([{ body: openAiReply({ content: secret + note }) }], async (url, received) => {
    const dir = await mkdtemp(join(tmpdir(), "ariadne-claims-report-"));
    const claimPrompt = readFileSync("prompts/claims-2021.md", "utf8").replace(/\r\n?/g, "\n");
    const environment = { ...baseEnvironment, ARIADNE_LLM_BASE_URL: url };
    const report = await withBenchmarkModel(
      sessionOptions(dir, environment, { kind: "fixture", benchmark: "claims" }),
      (ask) =>
        measureClaimAnswers(
          [{ id: "fixture", trial, note }],
          (row) =>
            ask(
              [
                { role: "system", content: claimPrompt },
                {
                  role: "user",
                  content: benchmarkUserInput(
                    "claims",
                    row.trial,
                    row.note,
                    seed.rules.filter((rule) => rule.trial === trial),
                  ),
                },
              ],
              false,
              false,
            ),
          () => Promise.resolve({ checks: [{ result: "unverifiable", trial: "NCT123" }] }),
        ),
    );
    expect(received[0].body).not.toHaveProperty("response_format");
    expect(received[0].body).not.toHaveProperty("tools");
    expect(report).toMatchObject({
      answersChecked: 1,
      counts: { unverifiable: 1 },
      answers: [{ trial, inputTokens: 5, outputTokens: 2 }],
    });
    const resultPath = join(dir, "claims-test.json");
    await writeFile(resultPath, JSON.stringify(report));
    const saved = await readFile(resultPath, "utf8");
    for (const raw of [secret, note, claimPrompt, "NCT123"]) expect(saved).not.toContain(raw);
  });
});

test("redacts echoed input on HTTP errors, invalid JSON and denied redirects", async () => {
  const raw = secret + note + prompt;
  await mockServer(
    [{ status: 400, body: raw }, { body: raw }, { status: 302, body: raw, location: "/redirected" }],
    async (url, received) => {
      const dir = await mkdtemp(join(tmpdir(), "ariadne-agent-errors-"));
      const environment = { ...baseEnvironment, ARIADNE_LLM_BASE_URL: url };
      await withBenchmarkModel(sessionOptions(dir, environment), async (ask) => {
        const errors = await Promise.allSettled([ask(first, false), ask(first, false), ask(first, false)]);
        for (const error of errors) {
          expect(error.status).toBe("rejected");
          if (error.status !== "rejected") continue;
          const text = String(error.reason);
          expect(text).toContain("Model request");
          for (const value of [secret, note, prompt]) expect(text).not.toContain(value);
          expect((error.reason as Error).cause).toBeUndefined();
        }
        expect(received).toHaveLength(3);
        expect(received.every(({ path }) => path === "/chat/completions")).toBe(true);
      });
    },
  );
});

test("records provider finish reasons and accepts only explicitly registered response aliases", async () => {
  const alias = model + ":deployment";
  await mockServer(
    [
      { body: openAiReply({ content: "{" }, undefined, "length", alias) },
      { body: openAiReply({ content: "{" }, undefined, secret, alias) },
      { body: openAiReply({ content: "{}" }, undefined, "stop", model + ":different") },
    ],
    async (url) => {
      const dir = await mkdtemp(join(tmpdir(), "ariadne-agent-alias-"));
      const environment = {
        ...baseEnvironment,
        ARIADNE_LLM_BASE_URL: url,
        ARIADNE_AGENT_RESPONSE_MODEL_ALIASES: alias,
      };
      const plan = resolveBenchmarkEndpoint(environment);
      expect(plan.responseModelAliases).toEqual([alias]);
      expect(() =>
        resolveBenchmarkEndpoint({ ...environment, ARIADNE_AGENT_RESPONSE_MODEL_ALIASES: "some-model-latest" }),
      ).toThrow("pinned IDs");
      await withBenchmarkModel(sessionOptions(dir, environment), async (ask) => {
        expect(await ask(first, false)).toMatchObject({ finishReason: "length" });
        expect(await ask(first, false)).toMatchObject({ finishReason: "other" });
        await expect(ask(first, false)).rejects.toThrow("different model from the registration");
      });
    },
  );
});

test("truncated chatbot output is counted separately and never checked as complete prose", async () => {
  const check = vi.fn();
  const report = await measureClaimAnswers(
    [{ id: "fixture", trial, note }],
    () =>
      Promise.resolve({ content: secret + note, finishReason: "max_tokens" as const, inputTokens: 5, outputTokens: 2 }),
    check,
  );
  expect(check).not.toHaveBeenCalled();
  expect(report).toMatchObject({
    truncatedAnswers: 1,
    withoutClaims: 0,
    answers: [{ finishReason: "max_tokens", checks: [] }],
  });
  expect(JSON.stringify(report)).not.toContain(secret);
});

test.each([
  ["https://openrouter.ai/api/v1", { effort: "none", exclude: true }],
  ["https://example.test/api/v1", undefined],
])("sends the non-reasoning setting only through OpenRouter (%s)", async (base, reasoning) => {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: URL, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return Promise.resolve(
        new Response(JSON.stringify(openAiReply({ content: final })), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  const dir = await mkdtemp(join(tmpdir(), "ariadne-agent-reasoning-"));
  const environment = { ...baseEnvironment, ARIADNE_LLM_BASE_URL: base };
  await withBenchmarkModel(sessionOptions(dir, environment), (request) => request(first, false));
  expect(bodies).toHaveLength(1);
  expect(bodies[0].reasoning).toEqual(reasoning);
});
