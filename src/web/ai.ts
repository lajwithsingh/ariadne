/**
 * Optional AI answers for Ask Ariadne. The user supplies their own OpenRouter key; the model
 * receives the question and Ariadne's structured results (verdicts, public rule text and the
 * concept names of the facts read), never the note's text or any span quoted from it.
 */
import type { RuleView } from "./insight.js";

/** AI providers the user can choose. All but Anthropic speak the OpenAI chat completions format. */
export const aiProviders = [
  {
    id: "openrouter",
    label: "OpenRouter (many models)",
    base: "https://openrouter.ai/api/v1",
    model: "deepseek/deepseek-v4.1-flash-1017",
    format: "openai",
  },
  { id: "openai", label: "OpenAI", base: "https://api.openai.com/v1", model: "", format: "openai" },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    base: "https://api.anthropic.com/v1",
    model: "claude-sonnet-5-5",
    format: "anthropic",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    base: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "",
    format: "openai",
  },
  { id: "groq", label: "Groq", base: "https://api.groq.com/openai/v1", model: "", format: "openai" },
  { id: "mistral", label: "Mistral", base: "https://api.mistral.ai/v1", model: "", format: "openai" },
  { id: "deepseek", label: "DeepSeek", base: "https://api.deepseek.com/v1", model: "deepseek-chat", format: "openai" },
  { id: "ollama", label: "Local Ollama (no key)", base: "http://localhost:11434/v1", model: "", format: "openai" },
] as const;

export type AiProvider = (typeof aiProviders)[number];

type State = "eligible" | "needs_checking" | "ruled_out";

export interface AiContextInput {
  facts: readonly { concept: string; certainty: string; when?: { at?: string; agoDays?: number } }[];
  age?: number;
  sex?: string;
  verdicts: readonly { trial: string; state: State; rules: readonly { rule: string; value: string }[] }[];
  rules: ReadonlyMap<string, RuleView>;
  titles: ReadonlyMap<string, string>;
  names: ReadonlyMap<string, string>;
  /** The trial open on screen, always included. */
  open?: string;
  /** Trials included per verdict, in ranked order. */
  perState?: number;
}

/** The data the model may answer from, as JSON. */
export function aiContext({ facts, age, sex, verdicts, rules, titles, names, open, perState = 15 }: AiContextInput) {
  const counts = { eligible: 0, needs_checking: 0, ruled_out: 0 };
  const taken = { eligible: 0, needs_checking: 0, ruled_out: 0 };
  const trials = [];
  for (const verdict of verdicts) {
    counts[verdict.state] += 1;
    if (verdict.trial !== open && taken[verdict.state] >= perState) continue;
    taken[verdict.state] += 1;
    const text = (rule: string) => rules.get(rule)?.text ?? rule;
    const reasons =
      verdict.state === "ruled_out"
        ? verdict.rules
            .filter(({ rule, value }) => (rules.get(rule)?.kind === "exc" ? value === "true" : value === "false"))
            .map(({ rule }) => "Blocked by: " + text(rule))
        : verdict.state === "needs_checking"
          ? verdict.rules
              .filter(({ value }) => value === "unknown")
              .slice(0, 4)
              .map(({ rule }) => "Not settled by the note: " + text(rule))
          : ["Every rule the note can be checked against is satisfied."];
    trials.push({
      id: verdict.trial,
      title: titles.get(verdict.trial) ?? verdict.trial,
      verdict: verdict.state,
      reasons,
    });
  }
  return JSON.stringify({
    counts,
    patient: {
      age,
      sex,
      facts: facts.map(({ concept, certainty, when }) => ({
        fact: names.get(concept) ?? concept,
        certainty,
        ...(when?.at && { on: when.at }),
      })),
    },
    trials,
  });
}

const system =
  "You explain clinical trial eligibility results produced by Ariadne, which decides with a rule graph. " +
  "Answer only from the JSON data you are given. Cite trial IDs. Never change or second-guess a verdict. " +
  "If the data does not answer the question, say what is missing. Keep answers under 150 words. " +
  "End with: Not medical advice.";

/** Ask the chosen provider one question about the results. Errors name the HTTP status only. */
export async function askAi(
  { provider, key, model }: { provider: AiProvider; key: string; model: string },
  question: string,
  context: string,
  request: typeof fetch = fetch,
) {
  const user = "Data:\n" + context + "\n\nQuestion: " + question;
  const anthropic = provider.format === "anthropic";
  const response = await request(provider.base + (anthropic ? "/messages" : "/chat/completions"), {
    method: "POST",
    headers: anthropic
      ? {
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
          "Content-Type": "application/json",
        }
      : { ...(key && { Authorization: "Bearer " + key }), "Content-Type": "application/json" },
    body: JSON.stringify(
      anthropic
        ? { model, max_tokens: 700, temperature: 0, system, messages: [{ role: "user", content: user }] }
        : {
            model,
            temperature: 0,
            max_tokens: 700,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          },
    ),
  });
  if (!response.ok) throw new Error("The AI request failed with HTTP " + response.status + ".");
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    content?: { type?: string; text?: string }[];
  };
  const answer = (
    anthropic ? body.content?.find(({ type }) => type === "text")?.text : body.choices?.[0]?.message?.content
  )?.trim();
  if (!answer) throw new Error("The AI returned no answer.");
  return answer;
}
