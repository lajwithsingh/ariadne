import { describe, expect, it } from "vitest";
import { aiContext, aiProviders, askAi } from "../../src/web/ai.js";

const [openrouter, , anthropic, , , , , ollama] = aiProviders;

const rules = new Map([
  ["T1#1", { text: "History of heart attack", kind: "exc" as const }],
  ["T2#1", { text: "Negative pregnancy test", kind: "inc" as const }],
]);
const input = {
  facts: [{ concept: "D009203", certainty: "past", when: { at: "2021-02-27" } }],
  age: 62,
  sex: "female",
  verdicts: [
    { trial: "T1", state: "ruled_out" as const, rules: [{ rule: "T1#1", value: "true" }] },
    { trial: "T2", state: "needs_checking" as const, rules: [{ rule: "T2#1", value: "unknown" }] },
    { trial: "T3", state: "eligible" as const, rules: [] },
  ],
  rules,
  titles: new Map([["T1", "Exercise trial"]]),
  names: new Map([["D009203", "Myocardial Infarction"]]),
};

describe("aiContext", () => {
  it("sends verdicts, rule text and fact names, and nothing quoted from the note", () => {
    const context = JSON.parse(aiContext(input)) as {
      counts: Record<string, number>;
      patient: { facts: { fact: string }[] };
      trials: { id: string; reasons: string[] }[];
    };
    expect(context.counts).toEqual({ eligible: 1, needs_checking: 1, ruled_out: 1 });
    expect(context.patient.facts).toEqual([{ fact: "Myocardial Infarction", certainty: "past", on: "2021-02-27" }]);
    expect(context.trials[0].reasons).toEqual(["Blocked by: History of heart attack"]);
    expect(context.trials[1].reasons).toEqual(["Not settled by the note: Negative pregnancy test"]);
    expect(aiContext(input)).not.toContain("span");
  });

  it("caps the trials per verdict but keeps the open one", () => {
    const many = { ...input, verdicts: [input.verdicts[0], { ...input.verdicts[0], trial: "T9" }], perState: 1 };
    expect(JSON.parse(aiContext(many)).trials.map(({ id }: { id: string }) => id)).toEqual(["T1"]);
    expect(JSON.parse(aiContext({ ...many, open: "T9" })).trials.map(({ id }: { id: string }) => id)).toEqual([
      "T1",
      "T9",
    ]);
  });
});

describe("askAi", () => {
  const capture = (reply: unknown) => {
    const sent: { url: string; init?: RequestInit }[] = [];
    const request = async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), init });
      return new Response(JSON.stringify(reply));
    };
    return { sent, request };
  };

  it("posts an OpenAI-format question with the user's key and returns the answer", async () => {
    const { sent, request } = capture({ choices: [{ message: { content: " Because. " } }] });
    const answer = await askAi({ provider: openrouter, key: "key-1", model: openrouter.model }, "Why?", "{}", request);
    expect(answer).toBe("Because.");
    expect(sent[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((sent[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer key-1");
    expect(JSON.parse(String(sent[0].init?.body)).model).toBe("deepseek/deepseek-v4.1-flash-1017");
  });

  it("speaks the Anthropic messages format, and sends no key header to a local model", async () => {
    const claude = capture({ content: [{ type: "text", text: "Claude says." }] });
    expect(await askAi({ provider: anthropic, key: "a", model: anthropic.model }, "q", "{}", claude.request)).toBe(
      "Claude says.",
    );
    expect(claude.sent[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect((claude.sent[0].init?.headers as Record<string, string>)["x-api-key"]).toBe("a");
    const local = capture({ choices: [{ message: { content: "Local." } }] });
    await askAi({ provider: ollama, key: "", model: "llama" }, "q", "{}", local.request);
    expect(local.sent[0].init?.headers).not.toHaveProperty("Authorization");
  });

  it("reports a failed request by status and an empty reply plainly", async () => {
    const choice = { provider: openrouter, key: "k", model: "m" };
    await expect(askAi(choice, "q", "{}", async () => new Response("no", { status: 401 }))).rejects.toThrow("HTTP 401");
    await expect(askAi(choice, "q", "{}", async () => new Response("{}"))).rejects.toThrow("no answer");
  });
});
