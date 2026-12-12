/**
 * A tool-calling assistant over Ariadne's MCP tools. The model never sees or sends a note: it names one of the
 * labelled synthetic sample patients and the caller substitutes that patient's text before calling the tool.
 */
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";

/** A tool call requested by the model. */
interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/** One message in an OpenAI-compatible chat. */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

/** A tool described to the model. */
export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** Send the conversation to a model and return its next message. */
export type Complete = (messages: readonly ChatMessage[], tools: readonly ToolSpec[]) => Promise<ChatMessage>;

/** A labelled synthetic patient the assistant may use. */
export interface SamplePatient {
  id: string;
  label: string;
  text: string;
}

/** The answer and the names of the tools the model called. */
export interface Answer {
  answer: string;
  calls: string[];
}

const maxRounds = 8;

const instructions = (patients: readonly SamplePatient[]) =>
  [
    "You are the assistant for Ariadne, a clinical trial eligibility graph. Answer only from tool results and say so when a tool cannot answer.",
    "Tools that need a patient take a `patient` id. The available synthetic sample patients are: " +
      patients.map(({ id, label }) => `${id} (${label})`).join("; ") +
      ". You cannot see their notes, only the tools' structured results.",
    "Never give medical advice. End every answer with: Ariadne explains trial rules. It is not medical advice.",
  ].join("\n");

/** Describe each MCP tool to the model, replacing the free-text `note` with a choice of sample patient. */
function specs(tools: Awaited<ReturnType<Client["listTools"]>>["tools"], patients: readonly SamplePatient[]) {
  return tools.map(({ name, description, inputSchema }): ToolSpec => {
    const {
      properties = {},
      required = [],
      ...schema
    } = inputSchema as {
      properties?: Record<string, unknown>;
      required?: string[];
    };
    const { note, ...rest } = properties;
    return {
      type: "function",
      function: {
        name,
        description: description ?? name,
        parameters: {
          ...schema,
          properties: note ? { patient: { type: "string", enum: patients.map(({ id }) => id) }, ...rest } : rest,
          required: note ? ["patient", ...required.filter((item) => item !== "note")] : required,
        },
      },
    };
  });
}

/** Run one tool call and return the JSON the model will read. */
async function runTool(client: Client, call: ToolCall, patients: readonly SamplePatient[], takesNote: Set<string>) {
  let args: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(call.function.arguments || "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    args = { ...parsed };
  } catch {
    return JSON.stringify({ error: "The tool arguments were not a JSON object." });
  }
  if (takesNote.has(call.function.name)) {
    const patient = patients.find(({ id }) => id === args.patient);
    if (!patient) return JSON.stringify({ error: "Unknown patient. Use one of: " + patients.map(({ id }) => id) });
    delete args.patient;
    args.note = patient.text;
  }
  const result = await client.callTool({ name: call.function.name, arguments: args });
  return JSON.stringify(result.structuredContent ?? result.content);
}

/** Answer a question by letting the model call Ariadne's read-only tools. */
export async function askAriadne(options: {
  client: Client;
  complete: Complete;
  question: string;
  patients: readonly SamplePatient[];
}): Promise<Answer> {
  const { client, complete, question, patients } = options;
  const { tools } = await client.listTools();
  const takesNote = new Set(
    tools.filter(({ inputSchema }) => "note" in (inputSchema.properties ?? {})).map(({ name }) => name),
  );
  const described = specs(tools, patients);
  const messages: ChatMessage[] = [
    { role: "system", content: instructions(patients) },
    { role: "user", content: question },
  ];
  const calls: string[] = [];
  for (let round = 0; round < maxRounds; round += 1) {
    const reply = await complete(messages, described);
    messages.push(reply);
    if (!reply.tool_calls?.length) {
      if (reply.content?.trim()) return { answer: reply.content, calls };
      break;
    }
    for (const call of reply.tool_calls) {
      calls.push(call.function.name);
      messages.push({ role: "tool", tool_call_id: call.id, content: await runTool(client, call, patients, takesNote) });
    }
  }
  // Out of rounds, or an empty reply: offer no tools and ask for an answer from the results gathered so far.
  messages.push({ role: "user", content: "Answer now from the tool results above. Do not call more tools." });
  const final = await complete(messages, []);
  if (!final.tool_calls?.length && final.content) return { answer: final.content, calls };
  throw new Error("The assistant made too many tool calls without answering.");
}
