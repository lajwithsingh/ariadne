/** Ask a hosted model a question about Ariadne's graph. The model reaches it only through the MCP tools. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { compilerModel } from "../bench/openrouter.js";
import { modelBaseUrl, modelEndpoint } from "../bench/model-http.js";
import { askAriadne, type ChatMessage, type Complete } from "../mcp/assistant.js";
import { ariadneMcp } from "../mcp/server.js";
import { openNodeConnection } from "../store/node.js";
import type { DemoSeed } from "../web/engine.js";

const question = process.argv
  .slice(2)
  .filter((arg) => !arg.startsWith("--"))
  .join(" ")
  .trim();
// A local .env (ignored by git) may hold the key; variables already set in the shell win.
if (existsSync(".env")) process.loadEnvFile(".env");
const key = process.env.ARIADNE_LLM_API_KEY;
const model = process.env.ARIADNE_LLM_MODEL ?? compilerModel;
const base = modelBaseUrl(process.env.ARIADNE_LLM_BASE_URL ?? "https://openrouter.ai/api/v1");

// With no question in a terminal, keep asking at a prompt until the judge types exit.
const interactive = !question && process.stdin.isTTY;
if (!question && !interactive) {
  console.error('Usage: npm run ask -- --allow-remote "Which trial would rule out the heart attack patient, and why?"');
  console.error("Or run npm run ask -- --allow-remote with no question to ask several at a prompt.");
  process.exit(2);
}
if (!key) {
  console.error(
    "Set ARIADNE_LLM_API_KEY to your OpenRouter key in .env (copy .env.example) or in the environment. Ariadne never prints or stores it.",
  );
  process.exit(2);
}
if (!process.argv.includes("--allow-remote")) {
  console.error(
    `This sends your question and Ariadne's structured tool results to ${base.hostname} (model ${model}).\n` +
      "No patient note is sent: the model can only name a labelled synthetic sample patient. Repeat with --allow-remote to continue.",
  );
  process.exit(2);
}

const complete: Complete = async (messages: readonly ChatMessage[], tools) => {
  const response = await fetch(modelEndpoint(base, "chat/completions"), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, ...(tools.length ? { tools } : {}), temperature: 0, max_tokens: 4000 }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`The model service answered HTTP ${response.status}.`);
  const body = (await response.json()) as { choices?: { message?: ChatMessage }[] };
  const message = body.choices?.[0]?.message;
  if (!message) throw new Error("The model service returned no message.");
  return message;
};

const seed = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../web/data/registry-2021.json"), "utf8"),
) as DemoSeed;
const conn = openNodeConnection();
const server = ariadneMcp(seed, conn, conn);
const client = new Client({ name: "ariadne-ask", version: "1" });
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await server.connect(serverTransport);
await client.connect(clientTransport);
const patients = seed.cases.map(({ id, label, text }) => ({ id, label: label ?? id, text }));
const ask = async (text: string) => {
  const { answer, calls } = await askAriadne({ client, complete, question: text, patients });
  console.log(`Tools called through MCP: ${calls.length ? calls.join(", ") : "none"}\n\n${answer}`);
};
try {
  if (interactive) {
    console.log(
      `Ask Ariadne about the ${seed.trials.length} trials and the sample patients: ${patients.map(({ label }) => label).join("; ")}.`,
    );
    console.log(`Model ${model} at ${base.hostname}. Type exit or press Enter on an empty line to stop.\n`);
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    for (;;) {
      const text = (await prompt.question("Ask Ariadne > ")).trim();
      if (!text || /^(exit|quit)$/i.test(text)) break;
      try {
        await ask(text);
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
      }
      console.log("");
    }
    prompt.close();
  } else await ask(question);
} finally {
  await client.close();
  conn.close();
}
