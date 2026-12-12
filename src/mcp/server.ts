/** Expose local read-only Ariadne tools over a caller-owned MCP transport. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Proof } from "../core/contracts.js";
import { SNAPSHOT_REFERENCE_DATE } from "../core/patient.js";
import type { QueryConnection } from "../store/connection.js";
import { createDemoEngine, type DemoSeed } from "../web/engine.js";

const disclaimer = "Ariadne explains trial rules. It is not medical advice.";
const note = z.string().trim().min(1).max(50_000);
const name = z.string().trim().min(1).max(180);
const trial = z.string().regex(/^NCT\d{8}$/);
const date = z.iso.date().optional();
const readOnly = { readOnlyHint: true, openWorldHint: false, destructiveHint: false, idempotentHint: true };

const errors = {
  unknown_trial: "That public trial ID is outside the loaded registry.",
  unknown_concept: "That concept is outside the loaded MeSH slice.",
  registry_unavailable: "Ariadne could not evaluate this request in the local registry.",
};
const invalidArguments = { error: "Unexpected tool argument." };

function result(data: object, isError = false) {
  const value = { ...data, disclaimer };
  return { isError, structuredContent: value, content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

function proofSummary(proof: Proof | undefined) {
  if (!proof) return;
  return { atom: proof.atom, value: proof.value, path: proof.path, reason: proof.reason };
}

/** Create a registry-backed MCP server that drops raw note and answer excerpts before returning results. */
export function ariadneMcp(
  seed: DemoSeed,
  conn: QueryConnection,
  db: { begin(): void; commit(): void; rollback(): void },
): McpServer {
  const engine = createDemoEngine(seed, conn, db);
  const server = new McpServer({ name: "ariadne", version: "0.1.0" });
  const known = new Set(seed.trials.map(({ id }) => id));
  const lookup = (query: string) =>
    seed.concepts.find(([id, label]) => id === query || label.toLowerCase() === query.toLowerCase());
  const error = (code: keyof typeof errors) => result({ code, error: errors[code] }, true);
  const safely = (action: () => object | undefined) => {
    try {
      const data = action();
      return data === undefined ? error("unknown_concept") : result(data);
    } catch {
      return error("registry_unavailable");
    } finally {
      engine.clearPatient();
    }
  };
  const forTrial = (id: string, action: () => object) => (known.has(id) ? safely(action) : error("unknown_trial"));

  server.registerTool(
    "match_trials",
    {
      description: "Rank trial eligibility. Use labelled synthetic notes with any off-device assistant.",
      inputSchema: z.strictObject({ note, condition: name.optional(), date }, invalidArguments),
      annotations: readOnly,
    },
    ({ note, condition, date }) =>
      safely(() => {
        let candidates: string[] | undefined;
        if (condition) {
          const concept = lookup(condition);
          if (!concept) return;
          candidates = conn
            .query(
              "MATCH (t:Trial)-[:STUDIES]->(:Concept)-[:BROADER*0..8]->(:Concept {id:$id}) RETURN DISTINCT t.id AS id",
              { id: concept[0] },
            )
            .rows.map(({ id }) => z.string().parse(id));
          if (!candidates.length) return { trials: [] };
        }
        const { ranking } = engine.match(note, date ?? SNAPSHOT_REFERENCE_DATE, candidates);
        return { trials: ranking.slice(0, 25) };
      }),
  );
  server.registerTool(
    "explain_trial",
    {
      description: "Explain a registry trial verdict using public rules and structured evidence.",
      inputSchema: z.strictObject({ note, trial, date }, invalidArguments),
      annotations: readOnly,
    },
    ({ note, trial, date }) =>
      forTrial(trial, () => {
        const { verdicts } = engine.match(note, date ?? SNAPSHOT_REFERENCE_DATE, [trial]);
        const { state, rules, demographics } = verdicts[0];
        return {
          trial,
          state,
          demographicReason: demographics?.find(({ value }) => value === "false")?.reason,
          demographics,
          rules: rules.map((entry) => ({
            rule: entry.rule,
            value: entry.value,
            proof: proofSummary(entry.proof),
          })),
        };
      }),
  );
  server.registerTool(
    "rule_cost",
    {
      description: "Show exclusion costs in the bundled synthetic cohort.",
      inputSchema: z.strictObject({ trial }, invalidArguments),
      annotations: readOnly,
    },
    ({ trial }) => forTrial(trial, () => ({ cohort: "synthetic", ...engine.team(trial) })),
  );
  server.registerTool(
    "concept_path",
    {
      description: "Find a MeSH BROADER path between two concept names or IDs.",
      inputSchema: z.strictObject({ a: name, b: name }, invalidArguments),
      annotations: readOnly,
    },
    ({ a, b }) =>
      safely(() => {
        const start = lookup(a);
        const end = lookup(b);
        if (!start || !end) return;
        const path = conn.query(
          "MATCH p = (:Concept {id:$a})-[:BROADER*0..8]->(:Concept {id:$b}) RETURN [node IN nodes(p) | node.name] AS names ORDER BY size(names), names LIMIT 1",
          { a: start[0], b: end[0] },
        ).rows[0]?.names;
        return { path: path ?? [] };
      }),
  );
  server.registerTool(
    "check_claims",
    {
      description: "Verify claims from an answer against a local note and public eligibility rules.",
      inputSchema: z.strictObject({ note, answer: z.string().trim().min(1).max(50_000), date }, invalidArguments),
      annotations: readOnly,
    },
    ({ note, answer, date }) =>
      safely(() => {
        engine.match(note, date ?? SNAPSHOT_REFERENCE_DATE);
        return {
          checks: engine.claims(answer).map(({ claim, result, rule, proof, demographic }, index) => ({
            index,
            trial: claim.trial,
            says: claim.says,
            result,
            rule,
            proof: proofSummary(proof),
            demographic,
          })),
        };
      }),
  );
  return server;
}
