/** Grade chatbot assertions through the local claim-checking MCP tool. */
import { z } from "zod";
import type { BenchmarkReply } from "./agent-provider.js";
import { isTruncatedReply } from "./model-http.js";

const result = z.enum(["verified", "contradicted", "unverifiable"]);
const checkedAnswer = z.object({
  checks: z.array(
    z.object({
      result,
      trial: z
        .string()
        .optional()
        .transform((id) => (id && /^NCT\d{8}$/.test(id) ? id : undefined)),
      rule: z
        .string()
        .regex(/^NCT\d{8}#\d+$/)
        .optional(),
    }),
  ),
});

/** A benchmark input held in memory with an optional expected synthetic decision. */
export interface ClaimBenchmarkCase {
  id: string;
  trial: string;
  note: string;
  expected?: z.infer<typeof result>;
}

/** Count recognized claims and keep verdict categories and public IDs without storing answer or note text. */
export async function measureClaimAnswers(
  cases: readonly ClaimBenchmarkCase[],
  answer: (
    item: ClaimBenchmarkCase,
  ) => Promise<Pick<BenchmarkReply, "content" | "inputTokens" | "outputTokens" | "finishReason">>,
  check: (item: ClaimBenchmarkCase, reply: string) => Promise<unknown>,
) {
  const counts = { verified: 0, contradicted: 0, unverifiable: 0 };
  const answers = [];
  let withoutClaims = 0;
  let truncatedAnswers = 0;
  for (const row of cases) {
    const reply = await answer(row);
    const { content, inputTokens, outputTokens, finishReason } = reply;
    if (isTruncatedReply(reply)) {
      truncatedAnswers++;
      answers.push({ id: row.id, trial: row.trial, checks: [], inputTokens, outputTokens, finishReason });
      continue;
    }
    const checked = checkedAnswer.safeParse(await check(row, content));
    if (!checked.success) throw new Error("The local claim checker returned an invalid result");
    const { checks } = checked.data;
    if (row.expected && (checks.length !== 1 || checks[0].result !== row.expected))
      throw new Error(`Unexpected result for mock claim case ${row.id}`);
    if (checks.length === 0) withoutClaims++;
    for (const claim of checks) counts[claim.result]++;
    answers.push({ id: row.id, trial: row.trial, checks, inputTokens, outputTokens, finishReason });
  }
  return { answersChecked: answers.length, withoutClaims, truncatedAnswers, counts, answers };
}
