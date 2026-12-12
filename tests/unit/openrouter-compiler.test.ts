import { createServer } from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { CompilerBudgetExceeded, openCompilerBudget, readCompilerUsage } from "../../src/bench/compiler-budget.js";
import { runModelCompilation } from "../../src/bench/model-compile.js";
import { compilerModel, openRouterClient, outputTokenLimit } from "../../src/bench/openrouter.js";
import { createDeterministicCompiler } from "../../src/core/compiler/deterministic.js";
import { buildMeshGraph } from "../../src/core/mesh.js";

test("reserves a new attempt after HTTP 500, HTTP 502, and a timeout", async () => {
  for (const retry of [
    () => Promise.resolve(new Response(null, { status: 500 })),
    () => Promise.resolve(new Response(null, { status: 502 })),
    () => Promise.reject(new DOMException("Fixture timeout", "TimeoutError")),
  ]) {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            id: compilerModel,
            endpoints: [
              {
                tag: "fixture",
                context_length: 4096,
                supported_parameters: ["response_format"],
                pricing: { prompt: "0.000001", completion: "0.000002" },
              },
            ],
          },
        }),
      )
      .mockImplementationOnce(retry)
      .mockResolvedValueOnce(
        Response.json({
          model: compilerModel,
          choices: [{ finish_reason: "stop", message: { content: "{}" } }],
          usage: { prompt_tokens: 10, completion_tokens: 3, cost: 0.0001 },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    try {
      const client = await openRouterClient({
        baseUrl: "https://example.test",
        key: "local-fixture",
        provider: "fixture",
        model: compilerModel,
        schema: {},
        retryDelayMs: 0,
      });
      const settle = vi.fn().mockResolvedValue(undefined);
      const reserve = vi.fn().mockResolvedValue(settle);
      expect(await client.request("fixture", "fixture", reserve)).toEqual({ format: "json", value: {}, raw: "{}" });
      expect(reserve).toHaveBeenCalledTimes(2);
      expect(settle).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  }
});

test("reserves the cap before sending, persists spend, and disallows a second writer", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ariadne-cost-"));
  try {
    const ledger = await openCompilerBudget(dir, 1, "pilot");
    await expect(readCompilerUsage(dir, "pilot")).rejects.toThrow("Wait for the live compiler");
    const settle = await ledger.reserve(0.9);
    await expect(ledger.reserve(0.2)).rejects.toBeInstanceOf(CompilerBudgetExceeded);
    await expect(openCompilerBudget(dir, 1, "other")).rejects.toThrow("locked");
    await settle({ inputTokens: 18, outputTokens: 12, reasoningTokens: 4, usd: 0.1 });
    await ledger.reserve(0.5);
    expect(ledger.summary()).toMatchObject({ usd: 0.1, unsettledUsd: 0.5, reasoningTokens: 4 });
    await ledger.close();
    const resumed = await openCompilerBudget(dir, 1, "pilot");
    await expect(resumed.reserve(0.41)).rejects.toBeInstanceOf(CompilerBudgetExceeded);
    expect(resumed.summary()).toMatchObject({ usd: 0.1, unsettledUsd: 0.5, requests: 2 });
    await resumed.close();
    expect(await readCompilerUsage(dir, "pilot")).toMatchObject({ usd: 0.1, unsettledUsd: 0.5, requests: 2 });
    expect((await readdir(dir)).sort()).toEqual(["compiler-usage.jsonl"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test.each([true, false])(
  "pins routing, validates responses, and caches with structured output set to %s",
  async (structured) => {
    const mesh = buildMeshGraph([
      { name: "Carcinoma, Non-Small-Cell Lung", ui: "D002289", trees: ["C04.588.894"], entries: [] },
    ]);
    const rules = createDeterministicCompiler(mesh)({
      id: "NCT00000005",
      criteria: [
        { kind: "inc", text: "BMI > 40" },
        { kind: "exc", text: "Hemoglobin below 9 g/dL" },
        { kind: "inc", text: "LVEF above 50%" },
        { kind: "inc", text: "Platelet count above 90,000/mm3" },
        { kind: "inc", text: "Histologically confirmed NSCLC" },
      ],
    });
    let requests = 0;
    const bodies: object[] = [];
    const server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.method === "GET") {
        response.end(
          JSON.stringify({
            data: {
              id: compilerModel,
              endpoints: [
                {
                  tag: "fixture",
                  context_length: 4096,
                  supported_parameters: ["reasoning", structured ? "structured_outputs" : "response_format"],
                  pricing: { prompt: "0.000001", completion: "0.000002" },
                },
              ],
            },
          }),
        );
        return;
      }
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        body += chunk;
      });
      request.on("end", () => {
        requests++;
        const payload = JSON.parse(body) as { messages: { content: string }[] };
        bodies.push(payload);
        const { rule } = JSON.parse(payload.messages[1].content) as { rule: { id: string } };
        const baseline = rules.find(({ id }) => id === rule.id);
        if (!baseline) {
          response.statusCode = 400;
          response.end("{}");
          return;
        }
        const candidate = { ...baseline, compiler: "model" };
        if (candidate.root.op === "ATOM") {
          candidate.root = {
            op: "ATOM",
            atom: {
              ...candidate.root.atom,
              ...(baseline.kind === "exc" && { concept: "D015992" }),
              ...(baseline.text.includes("NSCLC") && { concept: "D002289", span: "Histologically confirmed" }),
            },
          };
        }
        const truncated = baseline.text.startsWith("LVEF");
        const malformed = baseline.text.startsWith("Platelet");
        response.end(
          JSON.stringify({
            model: compilerModel,
            choices: [
              {
                finish_reason: truncated ? "length" : "stop",
                message: { content: truncated ? '{"partial":' : malformed ? "{" : JSON.stringify(candidate) },
              },
            ],
            usage: {
              prompt_tokens: 27,
              completion_tokens: 14,
              completion_tokens_details: { reasoning_tokens: 3 },
              cost: 0.0001,
            },
          }),
        );
      });
    });
    const dir = await mkdtemp(join(tmpdir(), "ariadne-model-"));
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Local mock did not bind to a port");
      const options = {
        rules,
        mesh,
        known: new Set(["D015992", "D006454", "D013318", "D010976", "D002289"]),
        dir,
        prompt: "Fixture JSON rule compiler",
        provider: "fixture",
        scope: "pilot" as const,
        environment: {
          ARIADNE_LLM_BASE_URL: `http://127.0.0.1:${address.port}/api/v1`,
          ARIADNE_LLM_API_KEY: "local-fixture",
          ARIADNE_LLM_MODEL: compilerModel,
          ARIADNE_MAX_USD: "1",
        },
      };
      const dry = await runModelCompilation({ ...options, concurrency: 2, mode: "dry" });
      expect(dry).toMatchObject({ requests: 5, concurrency: 2 });
      expect(dry.estimatedUsd).toBeGreaterThan(0);
      expect(dry.estimatedDurationSeconds).toBe(160);
      expect(requests).toBe(0);
      await expect(
        runModelCompilation({
          ...options,
          mode: "live",
          environment: { ...options.environment, ARIADNE_MAX_USD: undefined },
        }),
      ).rejects.toThrow("ARIADNE_MAX_USD");
      const first = await runModelCompilation({ ...options, concurrency: 2, mode: "live" });
      expect(first.usage).toMatchObject({ reasoningTokens: 15, outputTokens: 70, usd: 0.0005 });
      expect([...first.outcomes.values()].map(({ rule, rejection }) => [rule.compiler, rejection])).toEqual([
        ["model", undefined],
        ["deterministic", "concept"],
        ["deterministic", "truncated"],
        ["deterministic", "invalid_json"],
        ["model", undefined],
      ]);
      const rejectionDir = join(dir, "compiler-pilot-rejections", "fixture", first.identity.promptHash);
      const reports = await Promise.all(
        (await readdir(rejectionDir)).map(
          async (name) =>
            JSON.parse(await readFile(join(rejectionDir, name), "utf8")) as { reason: string; answer: string },
        ),
      );
      expect(reports).toHaveLength(3);
      expect(reports).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ reason: "truncated", answer: '{"partial":' }),
          expect.objectContaining({ reason: "invalid_json", answer: "{" }),
          expect.objectContaining({ reason: "concept", answer: expect.stringContaining("D015992") }),
        ]),
      );
      for (const body of bodies)
        expect(body).toMatchObject({
          provider: { only: ["fixture"], allow_fallbacks: false, require_parameters: true },
          temperature: 0,
          max_tokens: outputTokenLimit,
          reasoning: { effort: "none", exclude: true },
          response_format: { type: structured ? "json_schema" : "json_object" },
        });
      const replay = await runModelCompilation({ ...options, mode: "live" });
      expect(replay.outcomes).toEqual(first.outcomes);
      expect(requests).toBe(5);
      expect(replay.usage).toEqual(first.usage);
      const ledgerPath = join(dir, "compiler-usage.jsonl");
      const originalLedger = await readFile(ledgerPath);
      const cached = await runModelCompilation({ ...options, mode: "cached", environment: {} });
      expect(cached.outcomes).toEqual(first.outcomes);
      expect(cached.usage).toMatchObject({ usd: 0.0005, requests: 5 });
      expect(requests).toBe(5);
      expect(await readFile(ledgerPath)).toEqual(originalLedger);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
