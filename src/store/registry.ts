/** Read and populate the public registry portion of an Ariadne store. */
import type { MeshGraph } from "../core/mesh.js";
import type { CompiledRule } from "../core/contracts.js";
import { z } from "zod";
import type { QueryConnection } from "./connection.js";
import { applySchema, loadCompiledRules, loadConcepts, loadTrials, type TrialRow } from "./load.js";
import { storedCompiledRules } from "./queries.js";

/** Registry nodes and edges only. Patient evidence is excluded from this transfer contract. */
export interface RegistryRows {
  concepts: [string, string, string[]][];
  broader: [string, string][];
  drugClasses: MeshGraph["drugClasses"];
  trials: TrialRow[];
  rules: CompiledRule[];
}

/** Public trial IDs whose records differ between two registry slices. */
export interface RegistryDiff {
  added: string[];
  changed: string[];
  outsideSlice: string[];
}

const trialReference = z.string().regex(/^NCT\d{8}$/);
const registryMetadata = z.object({
  id: trialReference,
  title: z.string(),
  status: z.string(),
  eligibilityText: z.string(),
});
const ruleReference = z.object({
  id: z.string(),
  trial: trialReference,
  kind: z.enum(["inc", "exc"]),
  text: z.string(),
});

/** Verifiable public metadata and criterion wording from a named condition slice. */
export const registryCaptureSchema = z
  .strictObject({
    version: z.literal(1),
    condition: z.string().trim().min(1),
    trials: z.array(registryMetadata).nonempty(),
    rules: z.array(ruleReference),
  })
  .refine(({ trials, rules }) => {
    const trialIds = new Set(trials.map(({ id }) => id));
    return (
      trialIds.size === trials.length &&
      new Set(rules.map(({ id }) => id)).size === rules.length &&
      rules.every(({ trial }) => trialIds.has(trial))
    );
  }, "Registry capture has duplicate identifiers or criteria without a trial");

/** Compare public metadata and original criterion wording across registry copies. */
export function diffRegistryTrials(
  baseline: Pick<RegistryRows, "trials" | "rules"> | z.infer<typeof registryCaptureSchema>,
  current: Pick<RegistryRows, "trials" | "rules"> | z.infer<typeof registryCaptureSchema>,
): RegistryDiff {
  if ("condition" in baseline && "condition" in current && baseline.condition !== current.condition)
    throw new Error("Compare two captures of the same MeSH condition");
  const criteria = (rules: readonly z.infer<typeof ruleReference>[]) => {
    const signatures = new Map<string, string[]>();
    for (const { id, trial, kind, text } of rules) {
      const signature = JSON.stringify([id, kind, text]);
      const terms = signatures.get(trial);
      if (terms) terms.push(signature);
      else signatures.set(trial, [signature]);
    }
    for (const terms of signatures.values()) terms.sort();
    return signatures;
  };
  const beforeRules = criteria(baseline.rules);
  const afterRules = criteria(current.rules);
  const original = new Map(baseline.trials.map((trial) => [trial.id, trial]));
  const incoming = new Set(current.trials.map(({ id }) => id));
  return {
    added: [...incoming].filter((id) => !original.has(id)).sort(),
    changed: current.trials
      .filter((trial) => {
        const old = original.get(trial.id);
        return (
          old &&
          (old.title !== trial.title ||
            old.status !== trial.status ||
            old.eligibilityText !== trial.eligibilityText ||
            JSON.stringify(beforeRules.get(old.id)) !== JSON.stringify(afterRules.get(trial.id)))
        );
      })
      .map(({ id }) => id)
      .sort(),
    outsideSlice: [...original.keys()].filter((id) => !incoming.has(id)).sort(),
  };
}

/** Initialize a registry-only graph before opening any patient transaction. */
export function loadRegistry(
  conn: QueryConnection,
  db: { begin(): void; commit(): void; rollback(): void },
  registry: RegistryRows,
): void {
  applySchema(conn, { fulltext: false });
  db.begin();
  try {
    loadConcepts(conn, {
      concepts: registry.concepts.map(([ui, name, trees]) => ({ ui, name, trees })),
      broader: registry.broader.map(([from, to]) => ({ from, to })),
      drugClasses: registry.drugClasses,
    });
    loadTrials(conn, registry.trials);
    loadCompiledRules(conn, registry.rules);
    db.commit();
  } catch (error) {
    db.rollback();
    throw error;
  }
}

/** Read registry rows and compiled rule trees from a local Relate graph. */
export function readRegistry(conn: QueryConnection): RegistryRows {
  const trials = conn
    .query(
      "MATCH (t:Trial) OPTIONAL MATCH (t)-[:STUDIES]->(c:Concept) RETURN t.id AS id, properties(t) AS trial, collect(c.id) AS studies ORDER BY id",
    )
    .rows.map(({ trial, studies }) => ({ ...(trial as Omit<TrialRow, "studies">), studies: studies as string[] }));
  const concepts = conn.query("MATCH (c:Concept) RETURN c.id AS id, c.name AS name, c.trees AS trees ORDER BY id").rows;
  const broader = conn.query("MATCH (a:Concept)-[:BROADER]->(b:Concept) RETURN a.id AS src, b.id AS dst").rows;
  const drugClasses = conn.query(
    "MATCH (a:Concept)-[r:IS_A_CLASS]->(b:Concept) RETURN a.id AS src, b.id AS dst, r.source AS source",
  ).rows;
  return {
    trials,
    rules: storedCompiledRules(
      conn,
      trials.map(({ id }) => id),
    ),
    concepts: concepts.map(({ id, name, trees }) => [id as string, name as string, trees as string[]]),
    broader: broader.map(({ src, dst }) => [src as string, dst as string]),
    drugClasses: drugClasses.map(({ src, dst, source }) => ({
      from: src as string,
      to: dst as string,
      source: source as "PA" | "tree",
    })),
  };
}
