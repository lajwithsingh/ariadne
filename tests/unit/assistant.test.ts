import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, test } from "vitest";
import { askAriadne, type ChatMessage, type Complete } from "../../src/mcp/assistant.js";
import { ariadneMcp } from "../../src/mcp/server.js";
import { openNodeConnection } from "../../src/store/node.js";
import type { DemoSeed } from "../../src/web/engine.js";

async function connect() {
  const seed = JSON.parse(readFileSync(new URL("../../web/data/demo.json", import.meta.url), "utf8")) as DemoSeed;
  const conn = openNodeConnection();
  const server = ariadneMcp(seed, conn, conn);
  const client = new Client({ name: "test-client", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const patients = seed.cases.map(({ id, label, text }) => ({ id, label: label ?? id, text }));
  return { client, patients, close: () => Promise.all([client.close(), conn.close()]) };
}

const call = (name: string, args: object): ChatMessage => ({
  role: "assistant",
  content: null,
  tool_calls: [{ id: "call-1", type: "function", function: { name, arguments: JSON.stringify(args) } }],
});

test("the model reaches the graph through MCP tools and never sees a note", async () => {
  const { client, patients, close } = await connect();
  const sent: string[] = [];
  const replies: ChatMessage[] = [
    call("match_trials", { patient: patients[0].id }),
    { role: "assistant", content: "Done. Ariadne explains trial rules. It is not medical advice." },
  ];
  const complete: Complete = async (messages, tools) => {
    sent.push(JSON.stringify({ messages, tools }));
    return replies.shift() as ChatMessage;
  };
  try {
    const { answer, calls } = await askAriadne({ client, complete, question: "Rank the trials", patients });
    expect(calls).toEqual(["match_trials"]);
    expect(answer).toContain("not medical advice");
    const everything = sent.join("\n");
    expect(everything).toContain("trials");
    for (const { text } of patients) expect(everything).not.toContain(text);
    expect(everything).not.toContain('"note"');
    expect(everything).toContain('"patient"');
  } finally {
    await close();
  }
});

test("an unknown patient, bad arguments and endless tool calls are refused", async () => {
  const { client, patients, close } = await connect();
  const seen: string[] = [];
  const replies: ChatMessage[] = [
    call("match_trials", { patient: "someone-real" }),
    { role: "assistant", content: "stop" },
  ];
  try {
    await askAriadne({
      client,
      patients,
      question: "q",
      complete: async (messages) => {
        seen.push(messages.at(-1)?.content ?? "");
        return replies.shift() as ChatMessage;
      },
    });
    expect(seen[1]).toContain("Unknown patient");
    const bad: ChatMessage = {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "x", type: "function", function: { name: "rule_cost", arguments: "[1]" } }],
    };
    await expect(askAriadne({ client, patients, question: "q", complete: async () => bad })).rejects.toThrow(
      "too many tool calls",
    );
    const late = await askAriadne({
      client,
      patients,
      question: "q",
      complete: async (_messages, tools) => (tools.length ? bad : { role: "assistant", content: "from what I have" }),
    });
    expect(late.answer).toBe("from what I have");
  } finally {
    await close();
  }
});
