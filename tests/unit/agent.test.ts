import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { evaluateAgent, sampleAgentPairs, withAriadneTools } from "../../src/bench/agent.js";
import type { DemoSeed } from "../../src/web/engine.js";

test("the registered sampler makes a stable balanced development set", () => {
  const one = new Map([
    ["NCT00000001", 1],
    ["NCT00000002", 0],
    ["NCT00000003", 2],
  ]);
  const two = new Map([
    ["NCT00000004", 2],
    ["NCT00000005", 1],
  ]);
  const pairs = sampleAgentPairs(
    new Map([
      ["2", one],
      ["3", two],
    ]),
    1,
  );
  expect(pairs.map(({ expected }) => expected)).toEqual(["excluded", "eligible"]);
  expect(
    sampleAgentPairs(
      new Map([
        ["3", two],
        ["2", one],
      ]),
      1,
    ),
  ).toEqual(pairs);
  expect(() => sampleAgentPairs(new Map([["2", one]]), 2)).toThrow("enough pairs");
});

test("mock model improves after the real local MCP call and transcripts omit the note", async () => {
  const seed = JSON.parse(readFileSync("web/data/demo.json", "utf8")) as DemoSeed;
  const pair = { topic: "synthetic", trial: "NCT00000001", expected: "excluded" as const };
  const note = seed.cases[0].text + " planted-private-marker";
  const checked = await withAriadneTools(seed, (client) =>
    evaluateAgent({
      pairs: [pair],
      notes: new Map([[pair.topic, note]]),
      seed,
      prompt: "Fixture only",
      repeats: 1,
      model: (messages, tool) => {
        const grounded = messages.some(
          ({ role, content }) => role === "tool" && content.includes('"state":"ruled_out"'),
        );
        return Promise.resolve({
          content: JSON.stringify({
            decision: grounded ? "excluded" : "eligible",
            ruleIds: [pair.trial + "#2", pair.trial + "#999"],
          }),
          toolCalls: tool ? [{ function: { name: "explain_trial", arguments: {} } }] : [],
          inputTokens: 1,
          outputTokens: 1,
        });
      },
      explain: async (note, trial) => {
        const response = await client.callTool({ name: "explain_trial", arguments: { note, trial } });
        expect(response.isError).toBe(false);
        return response.structuredContent;
      },
    }),
  );
  expect(checked.summary.baseline).toMatchObject({ correct: 0, falseEligible: 1, invalidCitations: 1 });
  expect(checked.summary.withTools).toMatchObject({ correct: 1, falseEligible: 0, usedTool: 1 });
  expect(JSON.stringify(checked)).not.toContain("planted-private-marker");
});

test("keeps truncated and malformed paired answers separate", async () => {
  const seed = JSON.parse(readFileSync("web/data/demo.json", "utf8")) as DemoSeed;
  const pair = { topic: "synthetic", trial: "NCT00000001", expected: "excluded" as const };
  const result = await evaluateAgent({
    seed,
    pairs: [pair],
    notes: new Map([[pair.topic, seed.cases[0].text]]),
    prompt: "Fixture",
    repeats: 1,
    model: (_, tools) =>
      Promise.resolve({
        content: "{",
        inputTokens: 0,
        outputTokens: 0,
        toolCalls: tools ? [{ function: { name: "explain_trial", arguments: {} } }] : [],
        finishReason: tools ? "max_tokens" : "stop",
      }),
    explain: () => {
      throw new Error("A truncated tool call must never run");
    },
  });
  expect(result.summary.baseline).toMatchObject({ invalid: 1, truncated: 0 });
  expect(result.summary.withTools).toMatchObject({ invalid: 0, truncated: 1, usedTool: 0 });
  expect(result.transcripts.map(({ decision, finishReason }) => [decision, finishReason])).toEqual([
    ["invalid", "stop"],
    ["truncated", "max_tokens"],
  ]);
});
