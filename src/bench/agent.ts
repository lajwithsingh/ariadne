/** Compare a single registered model with and without a read-only graph explanation. */
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import registration from "../../config/agent-2021.json" with { type: "json" };
import { createDeterministicCompiler } from "../core/compiler/deterministic.js";
import { buildMeshGraph } from "../core/mesh.js";
import type { Qrels } from "../core/metrics.js";
import { SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import { ariadneMcp } from "../mcp/server.js";
import { trialMetadata } from "../store/load.js";
import { openNodeConnection } from "../store/node.js";
import type { DemoSeed } from "../web/engine.js";
import { dataDir, extraRuleConcepts, loadMeshDescriptors, loadTopics, loadTrials } from "./data.js";
import type { BenchmarkMessage, BenchmarkModel, BenchmarkReply } from "./agent-provider.js";
import { isTruncatedReply } from "./model-http.js";

/** One independently judged NIST development pair selected without opening notes. */
export interface AgentPair {
  topic: string;
  trial: string;
  expected: "eligible" | "excluded";
}

/** The catalog and transient note lookup for the selected development records. */
export interface BenchmarkStudy {
  seed: DemoSeed;
  notes: Map<string, string>;
}

/** Serialize the registered public trial and note in the existing benchmark's prompt shape. */
export function benchmarkUserInput(
  benchmark: "agent" | "claims",
  trial: string,
  note: string,
  rules: DemoSeed["rules"],
): string {
  const criteria = rules.map(({ id, kind, text }) => ({ id, kind, text }));
  return benchmark === "agent"
    ? JSON.stringify({ trial, date: SNAPSHOT_REFERENCE_DATE, note, criteria })
    : JSON.stringify({ trial, note, rules: criteria });
}

/** Rank each judgment class by a fixed seeded hash and take equal-sized groups. */
export function sampleAgentPairs(qrels: Qrels, perJudgment = registration.pairsPerJudgment): AgentPair[] {
  return ([1, 2] as const).flatMap((judgment) => {
    const eligible: { topic: string; trial: string; order: string }[] = [];
    for (const [topic, pool] of qrels)
      for (const [trial, grade] of pool)
        if (grade === judgment)
          eligible.push({
            topic,
            trial,
            order: createHash("sha256")
              .update(JSON.stringify([registration.seed, topic, trial]))
              .digest("hex"),
          });
    if (eligible.length < perJudgment) throw new Error("The development judgments do not contain enough pairs");
    return eligible
      .sort(
        (a, b) => a.order.localeCompare(b.order) || a.topic.localeCompare(b.topic) || a.trial.localeCompare(b.trial),
      )
      .slice(0, perJudgment)
      .map(({ topic, trial }) => ({ topic, trial, expected: judgment === 1 ? "excluded" : "eligible" }));
  });
}

/** Load only the selected 2021 records and keep their notes in memory. */
export async function loadAgentStudy(pairs: readonly AgentPair[], dir = dataDir()): Promise<BenchmarkStudy> {
  const ids = new Set(pairs.map(({ trial }) => trial));
  const catalog = await loadTrials(dir, ids);
  if (catalog.size !== ids.size) throw new Error("The local snapshot is missing selected development trials");
  const descriptors = loadMeshDescriptors(dir);
  const mesh = buildMeshGraph(descriptors);
  const headings = new Map(descriptors.map(({ name, ui }) => [name, ui]));
  const known = new Set(mesh.concepts.map(({ ui }) => ui));
  const compiler = createDeterministicCompiler(mesh);
  const trials = [...catalog.values()];
  const rules = trials.flatMap(compiler);
  const concepts = [...mesh.concepts, ...extraRuleConcepts(descriptors, known, rules)];
  const selectedTopics = new Set(pairs.map(({ topic }) => topic));
  const notes = new Map(
    loadTopics("2021", dir, registration.topicSha256)
      .filter(({ id }) => selectedTopics.has(id))
      .map(({ id, text }) => [id, text]),
  );
  if (notes.size !== selectedTopics.size) throw new Error("The selected development notes are incomplete");
  return {
    seed: {
      source: "NIST 2021 development",
      weights: { study: 0 },
      concepts: concepts.map(({ ui, name, trees }) => [ui, name, trees]),
      broader: mesh.broader.map(({ from, to }) => [from, to]),
      dict: mesh.terms,
      drugClasses: mesh.drugClasses,
      trials: trials.map((trial) => trialMetadata(trial, mesh.dict, headings, known, mesh.drugClasses)),
      rules,
      cases: [],
    },
    notes,
  };
}

/** Run benchmark requests on the same in-memory MCP transport and registry used by the local server. */
export async function withAriadneTools<T>(seed: DemoSeed, run: (client: Client) => Promise<T>): Promise<T> {
  const conn = openNodeConnection();
  const server = ariadneMcp(seed, conn, conn);
  const client = new Client({ name: "ariadne-benchmark", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return await run(client);
  } finally {
    await client.close();
    await server.close();
    conn.close();
  }
}

const ruling = z.object({
  decision: z.enum(["eligible", "excluded", "uncertain"]),
  ruleIds: z.array(z.string().regex(/^NCT\d{8}#\d+$/)).max(50),
});

type AgentTranscript = AgentPair & {
  repeat: number;
  arm: "baseline" | "withTools";
  decision: z.infer<typeof ruling>["decision"] | "invalid" | "truncated";
  ruleIds: string[];
  invalidCitations: number;
  usedTool: boolean;
  inputTokens: number;
  outputTokens: number;
  finishReason?: BenchmarkReply["finishReason"];
  toolRequestFinishReason?: BenchmarkReply["finishReason"];
};

/** Run the preregistered arms and retain only categorical outcomes, public IDs, and usage. */
export async function evaluateAgent(options: {
  pairs: readonly AgentPair[];
  notes: ReadonlyMap<string, string>;
  seed: DemoSeed;
  prompt: string;
  repeats: number;
  model: BenchmarkModel;
  explain: (note: string, trial: string) => Promise<unknown>;
}) {
  const { pairs, notes, seed, prompt, repeats, model, explain } = options;
  const transcripts: AgentTranscript[] = [];
  for (const pair of pairs) {
    const note = notes.get(pair.topic);
    if (!note) throw new Error("A sampled pair lacks local input");
    const criteria = seed.rules.filter(({ trial }) => trial === pair.trial);
    const knownRules = new Set(criteria.map(({ id }) => id));
    const user = benchmarkUserInput("agent", pair.trial, note, criteria);
    for (let repeat = 0; repeat < repeats; repeat++) {
      for (const arm of (repeat % 2 ? ["withTools", "baseline"] : ["baseline", "withTools"]) as (
        "baseline" | "withTools"
      )[]) {
        const messages: BenchmarkMessage[] = [
          { role: "system", content: prompt },
          { role: "user", content: user },
        ];
        const first = await model(messages, arm === "withTools");
        const toolCall =
          arm === "withTools" &&
          !isTruncatedReply(first) &&
          first.toolCalls.length === 1 &&
          first.toolCalls.find(
            ({ function: call }) => call.name === "explain_trial" && !Object.keys(call.arguments).length,
          );
        const usedTool = Boolean(toolCall);
        const reply = toolCall
          ? await model(
              [
                ...messages,
                { role: "assistant", content: "", tool_calls: [toolCall] },
                {
                  role: "tool",
                  tool_name: "explain_trial",
                  toolCallId: toolCall.id,
                  content: JSON.stringify(await explain(note, pair.trial)),
                },
              ],
              false,
            )
          : first;
        let decision: AgentTranscript["decision"] = "invalid";
        let ruleIds: string[] = [];
        if (isTruncatedReply(reply)) {
          decision = "truncated";
        } else {
          try {
            const parsed = ruling.safeParse(JSON.parse(reply.content));
            if (parsed.success) ({ decision, ruleIds } = parsed.data);
          } catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
          }
        }
        transcripts.push({
          topic: pair.topic,
          trial: pair.trial,
          expected: pair.expected,
          repeat: repeat + 1,
          arm,
          decision,
          ruleIds: ruleIds.filter((id) => knownRules.has(id)),
          invalidCitations: ruleIds.filter((id) => !knownRules.has(id)).length,
          usedTool,
          inputTokens: first.inputTokens + (usedTool ? reply.inputTokens : 0),
          outputTokens: first.outputTokens + (usedTool ? reply.outputTokens : 0),
          finishReason: reply.finishReason,
          toolRequestFinishReason: usedTool ? first.finishReason : undefined,
        });
      }
    }
  }
  const summary = Object.fromEntries(
    ["baseline", "withTools"].map((arm) => {
      const rows = transcripts.filter((row) => row.arm === arm);
      return [
        arm,
        {
          total: rows.length,
          correct: rows.filter(({ expected, decision }) => expected === decision).length,
          falseEligible: rows.filter(({ expected, decision }) => expected === "excluded" && decision === "eligible")
            .length,
          uncertain: rows.filter(({ decision }) => decision === "uncertain").length,
          invalid: rows.filter(({ decision }) => decision === "invalid").length,
          truncated: rows.filter(({ decision }) => decision === "truncated").length,
          invalidCitations: rows.reduce((n, row) => n + row.invalidCitations, 0),
          usedTool: rows.filter(({ usedTool }) => usedTool).length,
        },
      ];
    }),
  );
  return { summary, transcripts };
}
